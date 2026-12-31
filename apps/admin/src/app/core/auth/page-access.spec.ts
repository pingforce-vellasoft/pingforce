import { describe, it, expect } from 'vitest';
import { holds, opensPage } from './page-access';
import { workspaceMenu } from '../../pages/dashboard/dashboard-menu';

const labels = (profile: Parameters<typeof workspaceMenu>[0]) =>
  workspaceMenu(profile).flatMap((g) => g.items.map((i) => i.label));

describe('portal access', () => {
  it('a team manager gets the pages of the role, and no empty groups', () => {
    const manager = {
      roleCode: 'TEAM_LEAD',
      isAttendanceEnabled: true,
      permissions: {
        'EMPLOYEES:READ': 'TEAM',
        'FAULTS:READ': 'TEAM',
        'TRACKING:VIEW_LIVE': 'TEAM',
      },
    };
    expect(labels(manager)).toEqual(['Faults', 'Employees', 'Live Tracking']);
    expect(workspaceMenu(manager).map((g) => g.title)).toEqual([
      'Support',
      'People',
      'Network',
    ]);
    expect(holds(manager, 'EMPLOYEES:CREATE')).toBe(false);
  });

  it('own-records permissions belong to the phone app', () => {
    const field = {
      roleCode: 'EMPLOYEE_FIELD_STAFF',
      isAttendanceEnabled: true,
      permissions: { 'GEOFENCES:READ': 'OWN', 'ATTENDANCE:READ_OWN': 'OWN' },
    };
    expect(labels(field)).toEqual([]);
    expect(holds(field, 'GEOFENCES:READ')).toBe(true);
  });

  it('READ covers READ_OWN but not the other way round', () => {
    const permissions = { 'LEAVES:READ': 'TEAM', 'VISITS:READ_OWN': 'OWN' };
    expect(holds({ permissions }, 'LEAVES:READ_OWN')).toBe(true);
    expect(holds({ permissions }, 'VISITS:READ')).toBe(false);
  });

  it('Super Admin gets no workspace menu', () => {
    const superAdmin = { roleCode: 'SUPER_ADMIN' };
    expect(labels(superAdmin)).toEqual([]);
    expect(holds(superAdmin, 'ROLES:CREATE')).toBe(true);
  });

  it('an older API without permissions keeps the admin menu only', () => {
    expect(labels({ roleCode: 'ADMIN_MANAGER' })).toContain('Employees');
    expect(labels({ roleCode: 'TEAM_LEAD' })).toEqual([]);
    expect(opensPage(null, 'EMPLOYEES:READ')).toBe(false);
  });

  it('Geofences needs the attendance module', () => {
    const permissions = { 'GEOFENCES:READ': 'ALL' };
    expect(labels({ permissions })).toEqual([]);
    expect(labels({ permissions, isAttendanceEnabled: true })).toEqual([
      'Geofences',
    ]);
  });
});
