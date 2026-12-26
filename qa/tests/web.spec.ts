import type { Page } from '@playwright/test';
import { test, expect, bearer } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  // Also prevents a accidentally production-built admin from sending credentials to live APIs.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL!).origin)
      return route.abort('blockedbyclient');
    await route.continue();
  });
});

test('WEB-AUTH-001 protected route redirects to login', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole('button', { name: 'Sign In', exact: true }),
  ).toBeDisabled();
});

test('WEB-AUTH-002 admin credential login reaches dashboard', async ({
  page,
}) => {
  if (!process.env.QA_TEST_PASSWORD)
    throw new Error('QA_TEST_PASSWORD is required');
  await page.goto('/login');
  await page.getByLabel('Workspace ID (Tenant)').fill('QA_ALPHA');
  await page.getByLabel('Email').fill('admin@qa.pingforce.test');
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.QA_TEST_PASSWORD);
  const response = page.waitForResponse((r) =>
    r.url().endsWith('/api/v1/auth/login'),
  );
  // After login the page loads the profile; if /auth/me fails it clears the
  // session and the guard sends the user back to /login. Capture it.
  const profile = page.waitForResponse((r) =>
    r.url().endsWith('/api/v1/auth/me'),
  );
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  expect((await response).status()).toBe(200);
  const me = await profile;
  expect(me.status(), `/auth/me: ${await me.text()}`).toBe(200);
  await expect(page).toHaveURL(/\/dashboard/);
});

async function signIn(
  page: Page,
  workspace: string,
  email: string,
  password = process.env.QA_TEST_PASSWORD ?? '',
): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Workspace ID (Tenant)').fill(workspace);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

test('N-AUTH-05 login form checks fields and hides why a sign-in failed', async ({
  page,
}) => {
  // Login is limited to 10 a minute; the API tests just before used some.
  test.setTimeout(120_000);
  await new Promise((resolve) => setTimeout(resolve, 61_000));
  await page.goto('/login');
  const submit = page.getByRole('button', { name: 'Sign In', exact: true });
  await page.getByLabel('Email').focus();
  await page.getByLabel('Password', { exact: true }).focus();
  await page.getByLabel('Workspace ID (Tenant)').focus();
  await expect(page.getByText('Email is required')).toBeVisible();
  await expect(page.getByText('Password is required')).toBeVisible();
  await expect(submit).toBeDisabled();

  await page.getByLabel('Email').fill('not-an-email');
  await page.getByLabel('Password', { exact: true }).fill('anything');
  await expect(page.getByText('Enter a valid email address')).toBeVisible();
  await expect(submit).toBeDisabled();

  // An unknown email, so no seeded account collects a failed attempt.
  await signIn(page, 'QA_ALPHA', 'nobody@qa.pingforce.test', 'wrong-password');
  await expect(
    page.getByText('Invalid credentials or workspace ID'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  // Google sign-in is not built: N-AUTH-07 expects no button.
  await expect(page.getByText(/google/i)).toHaveCount(0);
});

test('N-AUTH-04 Super Admin lands on Tenants without the workspace menus', async ({
  page,
}) => {
  await signIn(page, '', 'super@qa.pingforce.test');
  await expect(page).toHaveURL(/\/dashboard\/platform\/tenants/);
  await expect(
    page.getByRole('heading', { name: 'Tenant Management' }),
  ).toBeVisible();
  const menu = page.locator('mat-nav-list');
  await expect(menu.getByText('Subscriptions', { exact: true })).toBeVisible();
  for (const item of ['Employees', 'Customers', 'Leave Approvals'])
    await expect(menu.getByText(item, { exact: true })).toHaveCount(0);
});

test('N-AUTH-08 a session ended elsewhere returns to login and says so', async ({
  page,
  request,
  accounts,
}) => {
  await signIn(page, 'QA_ALPHA', 'approver@qa.pingforce.test');
  await expect(page).toHaveURL(/\/dashboard$/);
  const token = await page.evaluate(() =>
    localStorage.getItem('pingforce_admin_token'),
  );
  const profile = () =>
    request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
  const { userId } = (await (await profile()).json()) as { userId: string };
  const ended = await request.post(
    `/api/v1/security/users/${userId}/sessions/revoke-all`,
    { headers: bearer(accounts.admin) },
  );
  expect(ended.ok(), await ended.text()).toBeTruthy();
  // The API may answer from its 5 s user cache first.
  await expect
    .poll(async () => (await profile()).status(), { timeout: 10_000 })
    .toBe(401);

  await page
    .locator('mat-nav-list')
    .getByText('Employees', { exact: true })
    .click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText('Your session has ended')).toBeVisible();
  // Nothing is left to sign back in with.
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});

test('N-AUTH-11 an unused portal warns, then signs out', async ({ page }) => {
  await page.clock.install();
  await signIn(page, 'QA_ALPHA', 'approver@qa.pingforce.test');
  await expect(page).toHaveURL(/\/dashboard$/);
  const warning = page.getByText(
    'You will be signed out in less than a minute',
  );

  await page.clock.fastForward('29:30');
  await expect(warning).toBeVisible();
  await page.keyboard.press('Shift');
  await expect(warning).toHaveCount(0);

  await page.clock.fastForward('29:30');
  await expect(warning).toBeVisible();
  await page.clock.fastForward('00:31');
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByText('You were signed out after 30 minutes without activity'),
  ).toBeVisible();
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});

test('N-AUTH-12 reopening the portal after 30 minutes asks to sign in', async ({
  page,
}) => {
  await signIn(page, 'QA_ALPHA', 'approver@qa.pingforce.test');
  await expect(page).toHaveURL(/\/dashboard$/);
  // As if the browser was closed at the last use, 31 minutes ago.
  await page.addInitScript(() =>
    localStorage.setItem(
      'pingforce_last_activity',
      String(Date.now() - 31 * 60_000),
    ),
  );
  await page.goto('/dashboard/workforce/employees');
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByText('You were signed out after 30 minutes without activity'),
  ).toBeVisible();
});

for (const [who, workspace, email] of [
  ['staff', 'QA_ALPHA', 'approver@qa.pingforce.test'],
  ['Super Admin', '', 'super@qa.pingforce.test'],
])
  test(`N-AUTH-13 portal Log out ends the login on the server: ${who}`, async ({
    page,
    request,
  }) => {
    await signIn(page, workspace, email);
    await expect(page).toHaveURL(/\/dashboard/);
    const refreshToken = await page.evaluate(() =>
      localStorage.getItem('pingforce_admin_refresh_token'),
    );
    expect(refreshToken).toBeTruthy();
    const ended = page.waitForResponse((r) =>
      r.url().endsWith('/api/v1/auth/logout-token'),
    );
    await page.getByRole('button', { name: 'Log out' }).click();
    expect((await ended).status()).toBe(200);
    await expect(page).toHaveURL(/\/login/);
    const renewed = await request.post('/api/v1/auth/refresh', {
      data: { refreshToken },
    });
    expect(renewed.status()).toBe(401);
  });
