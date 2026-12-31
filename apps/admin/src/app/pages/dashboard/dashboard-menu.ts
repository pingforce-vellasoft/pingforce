import {
  AccessProfile,
  PAGE_PERMISSIONS,
  PortalPage,
  opensPage,
} from '../../core/auth/page-access';

export interface MenuItem {
  readonly page: PortalPage;
  readonly icon: string;
  readonly label: string;
  /** Highlight only on this exact address, not on the pages below it. */
  readonly exact?: boolean;
}

export interface MenuGroup {
  readonly title: string;
  readonly items: readonly MenuItem[];
}

// Lead Pipeline, Payroll Cycles and Expense Claims are left out on purpose
// (hidden as per request); their pages still open by address.
const WORKSPACE_MENU: readonly MenuGroup[] = [
  {
    title: 'Support',
    items: [
      {
        page: 'crm/faults',
        icon: 'support_agent',
        label: 'Faults',
        exact: true,
      },
      { page: 'crm/faults/sla-policies', icon: 'timer', label: 'SLA Policies' },
    ],
  },
  {
    title: 'People',
    items: [
      { page: 'workforce/employees', icon: 'badge', label: 'Employees' },
      { page: 'workforce/devices', icon: 'smartphone', label: 'Devices' },
      {
        page: 'workforce/device-requests',
        icon: 'phonelink_setup',
        label: 'Device Requests',
      },
      { page: 'customers', icon: 'groups', label: 'Customers' },
    ],
  },
  {
    title: 'Workforce',
    items: [
      {
        page: 'workforce/attendance',
        icon: 'access_time',
        label: 'Attendance Logs',
      },
      {
        page: 'workforce/attendance-log',
        icon: 'fact_check',
        label: 'Daily Attendance',
      },
      {
        page: 'workforce/leaves',
        icon: 'event_available',
        label: 'Leave Approvals',
      },
      {
        page: 'workforce/visits',
        icon: 'where_to_vote',
        label: 'Field Visits',
      },
    ],
  },
  {
    title: 'Network',
    items: [
      { page: 'network/map', icon: 'share_location', label: 'Connection Map' },
      { page: 'tracking/live', icon: 'my_location', label: 'Live Tracking' },
    ],
  },
  {
    title: 'Analytics',
    items: [{ page: 'reports', icon: 'insights', label: 'Reports & KPIs' }],
  },
  {
    title: 'Settings',
    items: [
      { page: 'settings/geofences', icon: 'location_on', label: 'Geofences' },
      {
        page: 'rbac/roles',
        icon: 'admin_panel_settings',
        label: 'Roles & Permissions',
      },
    ],
  },
];

/** The menu a person gets: only pages they can open, no empty groups. */
export function workspaceMenu(
  profile: (AccessProfile & { isAttendanceEnabled?: boolean }) | null,
): MenuGroup[] {
  return WORKSPACE_MENU.map((group) => ({
    title: group.title,
    items: group.items.filter(
      ({ page }) =>
        opensPage(profile, PAGE_PERMISSIONS[page]) &&
        (page !== 'settings/geofences' || !!profile?.isAttendanceEnabled),
    ),
  })).filter((group) => group.items.length > 0);
}
