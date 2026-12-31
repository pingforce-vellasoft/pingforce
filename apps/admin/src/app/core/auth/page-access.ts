/** Granted permissions as `MODULE:ACTION`, each with its data scope. */
export type PermissionMap = Readonly<Record<string, string>>;

export interface AccessProfile {
  readonly roleCode?: string;
  /** Absent for Super Admin, and from an API older than this portal. */
  readonly permissions?: PermissionMap;
}

/** What a person must hold to open each workspace page under /dashboard. */
export const PAGE_PERMISSIONS = {
  'crm/leads': 'LEADS:READ',
  'crm/faults': 'FAULTS:READ',
  'crm/faults/sla-policies': 'FAULTS:MANAGE_SLA',
  'workforce/employees': 'EMPLOYEES:READ',
  'workforce/devices': 'DEVICES:READ',
  'workforce/device-requests': 'DEVICES:READ',
  'workforce/attendance': 'ATTENDANCE:READ',
  'workforce/attendance-log': 'ATTENDANCE:READ',
  'workforce/leaves': 'LEAVES:READ',
  'workforce/visits': 'VISITS:READ',
  customers: 'CUSTOMERS:READ',
  'network/map': 'NETWORK:READ',
  'tracking/live': 'TRACKING:VIEW_LIVE',
  reports: 'REPORTS:READ',
  'finance/payroll': 'PAYROLL:READ',
  'finance/claims': 'CLAIMS:READ',
  'settings/geofences': 'GEOFENCES:READ',
  'rbac/roles': 'ROLES:READ',
} as const;

export type PortalPage = keyof typeof PAGE_PERMISSIONS;

/** Whether the role holds a permission. The API checks again on every call. */
export function holds(
  profile: AccessProfile | null,
  permission: string,
): boolean {
  if (!profile) return false;
  if (profile.roleCode === 'SUPER_ADMIN') return true;
  const granted = profile.permissions;
  if (!granted) return profile.roleCode === 'ADMIN_MANAGER';
  // The API accepts READ wherever it asks for READ_OWN.
  return (
    permission in granted ||
    (permission.endsWith(':READ_OWN') &&
      permission.replace(/_OWN$/, '') in granted)
  );
}

/**
 * Workspace pages are for people who look after others. A permission that only
 * covers a person's own records (field staff) belongs to the phone app and does
 * not open a page. Super Admin works on the platform pages instead.
 */
export function opensPage(
  profile: AccessProfile | null,
  permission: string,
): boolean {
  return (
    profile?.roleCode !== 'SUPER_ADMIN' &&
    holds(profile, permission) &&
    profile?.permissions?.[permission] !== 'OWN'
  );
}
