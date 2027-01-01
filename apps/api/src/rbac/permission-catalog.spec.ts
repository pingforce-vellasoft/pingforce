import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { PERMISSION_CATALOG, SYSTEM_ROLE_GRANTS } from './permission-catalog';

describe('Fault SLA administration permission', () => {
  it('exists in the catalog and is included in the tenant admin defaults', () => {
    const isSlaGrant = (grant: { module: string; action: string }) =>
      grant.module === 'FAULTS' && grant.action === 'MANAGE_SLA';
    expect(PERMISSION_CATALOG.some(isSlaGrant)).toBe(true);
    expect(SYSTEM_ROLE_GRANTS['ADMIN_MANAGER'].some(isSlaGrant)).toBe(true);
  });

  it('is not granted to technician/employee roles', () => {
    for (const role of ['EMPLOYEE', 'EMPLOYEE_FIELD_STAFF']) {
      expect(
        SYSTEM_ROLE_GRANTS[role].some(
          (grant) => grant.module === 'FAULTS' && grant.action === 'MANAGE_SLA',
        ),
      ).toBe(false);
    }
  });
});

describe('Permissions the endpoints ask for', () => {
  it('all exist in the catalog, or nobody could ever hold them', () => {
    const src = join(__dirname, '..');
    const known = new Set(
      PERMISSION_CATALOG.map((p) => `${p.module}:${p.action}`),
    );
    // Super Admin only, who passes without a grant: no tenant role may hold it.
    known.add('platform:manage');
    const asked = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.controller.ts'))
      .flatMap((file) => [
        ...readFileSync(join(src, file), 'utf8').matchAll(
          /@RequirePermission\(\s*'(\w+)',\s*'(\w+)'/g,
        ),
      ])
      .map((match) => `${match[1]}:${match[2]}`);

    expect(asked.length).toBeGreaterThan(100);
    expect([...new Set(asked)].filter((p) => !known.has(p))).toEqual([]);
  });
});
