import { randomUUID } from 'node:crypto';
import { test, expect, bearer } from './fixtures';
import { canEditDatabase, passDeadline } from './qa-database';

/** Figures and lists the portal shows must match the records behind them. */

const tag = () => randomUUID().slice(0, 8);

test('N-RPT-03 SLA breaches follow the deadline, not the escalation', async ({
  request,
  accounts,
}) => {
  const admin = bearer(accounts.admin);
  // A customer of its own keeps other tests' faults out of the figures.
  const customer = await request.post('/api/v1/customers', {
    headers: admin,
    data: { customerCode: `QA-RPT-${tag()}`, legalName: 'QA Report Customer' },
  });
  expect(customer.status(), await customer.text()).toBe(201);
  const customerId = (await customer.json()).id as string;

  const raise = async (): Promise<string> => {
    const created = await request.post('/api/v1/faults', {
      headers: admin,
      data: {
        faultNumber: `QA-${randomUUID()}`,
        title: 'QA report',
        description: 'Synthetic breach figures',
        customerId,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    return (await created.json()).id as string;
  };
  const report = async () => {
    const response = await request.get(
      `/api/v1/reports/faults?customerId=${customerId}`,
      { headers: admin },
    );
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as { total: number; slaBreached: number };
  };

  const escalated = await raise();
  const escalation = await request.post(
    `/api/v1/faults/${escalated}/escalate`,
    { headers: admin, data: {} },
  );
  expect(escalation.status(), await escalation.text()).toBe(201);
  expect(await report()).toMatchObject({ total: 1, slaBreached: 0 });

  if (canEditDatabase) {
    const late = await raise();
    passDeadline(late);
    expect(await report()).toMatchObject({ total: 2, slaBreached: 1 });
    const list = await request.get(
      `/api/v1/faults?slaBreached=true&customerId=${customerId}`,
      { headers: admin },
    );
    const { items } = (await list.json()) as { items: { id: string }[] };
    expect(items.map((f) => f.id)).toEqual([late]);

    // Finishing it late does not undo the breach.
    const closed = await request.patch(`/api/v1/faults/${late}/status`, {
      headers: admin,
      data: { status: 'CLOSED', notes: 'QA: closed after the deadline' },
    });
    expect(closed.status(), await closed.text()).toBe(200);
    expect(await report()).toMatchObject({ total: 2, slaBreached: 1 });
  }
});

test('N-EMP-04/N-RBAC-02 one email per person; a deleted user frees the role', async ({
  request,
  accounts,
}) => {
  const admin = bearer(accounts.admin);
  const id = tag();
  const email = `person-${id}@qa.pingforce.test`;
  const role = await request.post('/api/v1/rbac/roles', {
    headers: admin,
    data: { name: `QA Role ${id}`, code: `QA_ROLE_${id.toUpperCase()}` },
  });
  expect(role.status(), await role.text()).toBe(201);
  const roleId = (await role.json()).id as string;

  const create = (code: string, primaryEmail: string, withRole = false) =>
    request.post('/api/v1/employees', {
      headers: admin,
      data: {
        employeeCode: `QA-${code}-${id}`,
        firstName: 'QA',
        lastName: code,
        primaryEmail,
        ...(withRole && { roleId }),
      },
    });
  const first = await create('ONE', email, true);
  expect(first.status(), await first.text()).toBe(201);
  const employeeId = (await first.json()).id as string;

  expect((await create('TWO', email.toUpperCase())).status()).toBe(409);
  const other = await create('THREE', `other-${id}@qa.pingforce.test`);
  expect(other.status(), await other.text()).toBe(201);
  const otherId = (await other.json()).id as string;
  const taken = await request.patch(`/api/v1/employees/${otherId}`, {
    headers: admin,
    data: { primaryEmail: email },
  });
  expect(taken.status()).toBe(409);

  const removeRole = () =>
    request.delete(`/api/v1/rbac/roles/${roleId}`, { headers: admin });
  expect((await removeRole()).status(), 'role in use').toBe(409);
  for (const gone of [employeeId, otherId])
    expect(
      (
        await request.delete(`/api/v1/employees/${gone}`, { headers: admin })
      ).status(),
    ).toBe(200);
  const removed = await removeRole();
  expect(removed.status(), await removed.text()).toBe(200);
});

test('P3-ATT-17/N-DSH-01 log search and dashboard figures answer from the database', async ({
  request,
  accounts,
}) => {
  const admin = bearer(accounts.admin);
  const found = await request.get('/api/v1/attendance/logs?search=qa%20emp', {
    headers: admin,
  });
  expect(found.status(), await found.text()).toBe(200);
  const nobody = await request.get(
    `/api/v1/attendance/logs?search=${randomUUID()}&sortBy=employee&sortDir=asc`,
    { headers: admin },
  );
  expect(nobody.status(), await nobody.text()).toBe(200);
  expect((await nobody.json()).total).toBe(0);

  const kpis = await request.get('/api/v1/reports/kpis', { headers: admin });
  expect(kpis.status(), await kpis.text()).toBe(200);
  expect(await kpis.json()).toMatchObject({
    workforce: { activeEmployees: expect.any(Number) },
    leaves: { pending: expect.any(Number) },
    visits: { overdue: expect.any(Number) },
    customers: { active: expect.any(Number) },
  });
});
