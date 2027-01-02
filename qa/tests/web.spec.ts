import type { APIRequestContext, Page } from '@playwright/test';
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

test('WEB-AUTH-002/N-AUTH-13 admin login reaches dashboard; Log out ends it', async ({
  page,
  request,
  accounts,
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

  // N-DSH-01: the tiles show this workspace's figures, never sample data.
  const kpis = await request.get('/api/v1/reports/kpis', {
    headers: bearer(accounts.admin),
  });
  const { workforce } = await kpis.json();
  await expect(
    page.locator('.kpi-tile', { hasText: 'Active Employees' }),
  ).toContainText(/\d/);
  expect(workforce.activeEmployees).toBeLessThan(1000);
  await expect(page.getByText('1,248')).toHaveCount(0);
  await expect(page.getByText('Sarah Jenkins')).toHaveCount(0);
  // N-NOT-04: the bell opens the person's own notifications.
  await page.getByRole('button', { name: 'Notifications' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await logOut(page, request);
});

/**
 * N-AUTH-13. Part of tests that sign in anyway: another sign-in would go over
 * the limit of 10 a minute that all tests share.
 */
async function logOut(page: Page, request: APIRequestContext): Promise<void> {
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
}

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

test('N-AUTH-04/N-AUTH-13 Super Admin lands on Tenants without the workspace menus; Log out ends it', async ({
  page,
  request,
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
  await logOut(page, request);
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

test('N-ADM-04 a page opened while signed out is shown after sign-in', async ({
  page,
}) => {
  await page.goto('/dashboard/workforce/leaves');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Workspace ID (Tenant)').fill('QA_ALPHA');
  await page.getByLabel('Email').fill('approver@qa.pingforce.test');
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.QA_TEST_PASSWORD ?? '');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/workforce\/leaves$/);
});

test('N-RBAC-05/P2-RBAC-07 a team manager gets the pages and buttons of the role only', async ({
  page,
}) => {
  await signIn(page, 'QA_ALPHA', 'manager@qa.pingforce.test');
  const menu = page.locator('mat-nav-list');
  await expect(menu.getByText('Employees', { exact: true })).toBeVisible();
  await expect(menu.getByRole('link')).toHaveCount(2); // Overview, Employees

  await menu.getByText('Employees', { exact: true }).click();
  await expect(page).toHaveURL(/\/workforce\/employees$/);
  await expect(page.getByTitle('View details').first()).toBeVisible();
  // Own team only: the manager and one direct report.
  await expect(page.locator('tr.mat-mdc-row')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'New Employee' })).toHaveCount(
    0,
  );
  await expect(page.getByTitle('Edit')).toHaveCount(0);
  await expect(page.getByTitle('Delete')).toHaveCount(0);

  await page.getByTitle('View details').first().click();
  await expect(page.getByText('Employment Details')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // A pasted address the role cannot use, or one that does not exist, goes
  // back to the dashboard.
  for (const path of [
    'workforce/leaves',
    'rbac/roles',
    'platform/tenants',
    'network',
  ]) {
    await page.goto(`/dashboard/${path}`);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
});
