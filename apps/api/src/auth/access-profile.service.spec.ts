import { NetworkFeatureGuard } from '../network/guards/network-feature.guard';
import { RbacService } from '../rbac/rbac.service';
import { AccessProfileService } from './access-profile.service';

const grants = {
  'EMPLOYEES:READ': 'TEAM',
  'NETWORK:READ': 'TEAM',
  'NETWORK:UPDATE': 'TEAM',
};

const profileFor = (
  roleCode: string,
  config: { enabled: boolean; employeeAccess: string },
) => {
  const cache = { get: jest.fn().mockResolvedValue(config) };
  const guard = new NetworkFeatureGuard({} as never, cache as never);
  const rbac = { listPermissions: jest.fn().mockResolvedValue(grants) };
  return new AccessProfileService(
    rbac as unknown as RbacService,
    guard,
  ).permissionsFor({ userId: 'u1', tenantId: 't1', roleCode });
};

describe('AccessProfileService', () => {
  it('leaves the Connection Map out when the module is off', async () => {
    await expect(
      profileFor('ADMIN_MANAGER', { enabled: false, employeeAccess: 'FULL' }),
    ).resolves.toEqual({ 'EMPLOYEES:READ': 'TEAM' });
  });

  it('applies the employee ceiling to a custom role', async () => {
    const access = (employeeAccess: string) =>
      profileFor('TEAM_LEAD', { enabled: true, employeeAccess });
    await expect(access('NONE')).resolves.toEqual({ 'EMPLOYEES:READ': 'TEAM' });
    await expect(access('VIEW')).resolves.toEqual({
      'EMPLOYEES:READ': 'TEAM',
      'NETWORK:READ': 'TEAM',
    });
  });

  it('does not apply the employee ceiling to the workspace admin', async () => {
    await expect(
      profileFor('ADMIN_MANAGER', { enabled: true, employeeAccess: 'NONE' }),
    ).resolves.toEqual(grants);
  });
});

describe('RbacService.listPermissions', () => {
  it('returns each grant with its scope, and nothing without a role', async () => {
    const cache = { get: jest.fn() };
    const rbac = new RbacService({} as never, cache as never);
    cache.get.mockResolvedValue({
      roleCode: 'TEAM_LEAD',
      grants: [{ module: 'VISITS', action: 'READ', dataScope: 'TEAM' }],
    });
    await expect(rbac.listPermissions('u1')).resolves.toEqual({
      'VISITS:READ': 'TEAM',
    });
    cache.get.mockResolvedValue({ roleCode: null, grants: [] });
    await expect(rbac.listPermissions('u1')).resolves.toEqual({});
  });
});
