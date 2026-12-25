import { execFileSync } from 'node:child_process';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { test, expect, bearer, login, type Session } from './fixtures';
import { LEAVE_DAYS } from './leave-days';

/**
 * Stops Redis and the database of the disposable QA stack and checks that the
 * API stays up, answers cleanly and recovers by itself. Runs last and alone
 * (playwright.config.mts), and only where the stack is ours to break.
 */
test.describe.configure({ mode: 'serial' });
test.skip(
  process.env.QA_OUTAGE_TESTS !== 'true',
  'needs the disposable QA Docker stack (QA_OUTAGE_TESTS=true)',
);

const REDIS = 'pingforce-qa-redis-1';
const DATABASE = 'pingforce-qa-qa-postgres-1';
const API = 'pingforce-qa-api-1';

const docker = (...args: string[]): string =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 60_000 }).trim();

/** Changes when the API process has crashed or been restarted. */
const apiProcess = (): string =>
  docker('inspect', '-f', '{{.State.Running}} {{.State.StartedAt}}', API);

/** Lines of a stack trace, server file paths, SQL or Prisma internals. */
const INTERNALS =
  /\n\s+at |node_modules|\/app\/|\bSELECT\b|prisma|ECONN|ENOTFOUND|qa-postgres|redis/i;

async function expectCleanError(response: APIResponse): Promise<void> {
  const text = await response.text();
  expect(response.status(), text).toBeGreaterThanOrEqual(500);
  const { path, ...body } = JSON.parse(text) as Record<string, unknown>;
  expect(path).toEqual(expect.any(String));
  expect(body).toMatchObject({
    statusCode: response.status(),
    requestId: response.headers()['x-request-id'],
    message: expect.any(String),
  });
  expect(JSON.stringify(body)).not.toMatch(INTERNALS);
}

let admin: Session;
let employee: Session;

test.beforeAll(async ({ playwright, baseURL }) => {
  test.setTimeout(180_000);
  // The login-heavy project ran just before: wait for its rate-limit window.
  await new Promise((resolve) => setTimeout(resolve, 61_000));
  const request = await playwright.request.newContext({ baseURL });
  admin = await login(request, 'admin');
  employee = await login(request, 'employee');
  await request.dispose();
});

test.afterAll(() => {
  docker('start', REDIS, DATABASE);
});

const get = (request: APIRequestContext, path: string, timeout = 10_000) =>
  request.get(`/api/v1/${path}`, { headers: bearer(admin), timeout });

test('P1-API-06 Redis outage: the API stays up, answers in time and recovers', async ({
  request,
}) => {
  test.setTimeout(180_000);
  const paths = ['employees', 'customers', 'leads', 'rbac/roles', 'auth/me'];
  for (const path of paths)
    expect((await get(request, path)).status(), path).toBe(200);
  const types = (await (
    await request.get('/api/v1/leaves/types', { headers: bearer(employee) })
  ).json()) as { id: string; code: string }[];
  const before = apiProcess();

  docker('stop', '-t', '5', REDIS);
  try {
    for (const path of paths) {
      const response = await get(request, path);
      if (response.status() !== 200) await expectCleanError(response);
    }
    // Submitting leave queues the reviewer's email, which needs Redis.
    const leave = await request.post('/api/v1/leaves/request', {
      headers: bearer(employee),
      timeout: 15_000,
      data: {
        leaveTypeId: types.find((type) => type.code === 'QA_ANNUAL')?.id,
        startDate: LEAVE_DAYS[48],
        endDate: LEAVE_DAYS[48],
        duration: 'FULL_DAY',
        reason: 'QA Redis outage',
      },
    });
    expect(leave.status(), await leave.text()).toBe(201);
    const { id } = (await leave.json()) as { id: string };
    await request.post(`/api/v1/leaves/${id}/withdraw`, {
      headers: bearer(employee),
      timeout: 15_000,
    });
    expect(apiProcess(), 'API kept running without Redis').toBe(before);
  } finally {
    docker('start', REDIS);
  }

  // The queue dashboard reads Redis through the API's own queue connections.
  const password = process.env.QA_TEST_PASSWORD ?? '';
  const operator = Buffer.from(`qa-ops:${password}`).toString('base64');
  await expect(async () => {
    const queues = await request.get('/api/queues/api/queues', {
      headers: { Authorization: `Basic ${operator}` },
      timeout: 5_000,
    });
    expect(queues.status()).toBe(200);
  }).toPass({ timeout: 60_000, intervals: [2_000] });
  expect(apiProcess(), 'recovered without an API restart').toBe(before);
});

test('P1-API-11 dropped database connections do not reach the user', async ({
  request,
}) => {
  test.setTimeout(90_000);
  const before = apiProcess();
  let sending = true;
  const statuses: number[] = [];
  // Two readers at about two requests a second: below the rate limit.
  const readers = ['employees', 'customers'].map(async (path) => {
    while (sending) {
      statuses.push((await get(request, path, 20_000)).status());
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  });
  try {
    for (let drop = 0; drop < 5; drop++) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      docker(
        'exec',
        DATABASE,
        'sh',
        '-c',
        'PGPASSWORD="$POSTGRES_PASS" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d pingforce_qa -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()"',
      );
    }
  } finally {
    sending = false;
    await Promise.all(readers);
  }
  expect(statuses.length).toBeGreaterThan(5);
  expect(statuses.filter((status) => status !== 200)).toEqual([]);
  expect(apiProcess()).toBe(before);
});

test('P1-API-06 and P1-API-11 database outage: clean 500, then recovery without an API restart', async ({
  request,
}) => {
  test.setTimeout(240_000);
  const before = apiProcess();

  docker('stop', '-t', '30', DATABASE);
  try {
    await expectCleanError(await get(request, 'employees', 45_000));
    expect(apiProcess(), 'API kept running without a database').toBe(before);
  } finally {
    docker('start', DATABASE);
  }

  await expect(async () => {
    expect((await get(request, 'employees', 20_000)).status()).toBe(200);
  }).toPass({ timeout: 120_000, intervals: [2_000] });
  expect(apiProcess(), 'recovered without an API restart').toBe(before);
});
