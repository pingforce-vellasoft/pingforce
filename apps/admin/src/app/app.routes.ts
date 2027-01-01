import { Route } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { passwordChangeGuard } from './core/auth/password-change.guard';
import {
  onboardingGuard,
  notOnboardedGuard,
} from './core/auth/onboarding.guard';
import { roleGuard } from './core/guards/role.guard';
import { PAGE_PERMISSIONS } from './core/auth/page-access';

export const appRoutes: Route[] = [
  {
    path: 'login',
    loadComponent: () =>
      import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    loadComponent: () =>
      import('./pages/login/tenant-register.component').then(
        (m) => m.TenantRegisterComponent,
      ),
  },
  {
    // Website self-signup lands here after a plan is chosen on pingforce.in
    // (carries ?subscriptionId=&email=&org=).
    path: 'signup',
    loadComponent: () =>
      import('./pages/login/tenant-register.component').then(
        (m) => m.TenantRegisterComponent,
      ),
  },
  {
    path: 'verify-email',
    loadComponent: () =>
      import('./pages/login/verify-email.component').then(
        (m) => m.VerifyEmailComponent,
      ),
  },
  {
    path: 'onboarding',
    canActivate: [authGuard, passwordChangeGuard, notOnboardedGuard],
    loadComponent: () =>
      import('./pages/onboarding/onboarding.component').then(
        (m) => m.OnboardingComponent,
      ),
  },
  {
    path: 'change-password',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/login/change-password.component').then(
        (m) => m.ChangePasswordComponent,
      ),
  },
  {
    path: 'dashboard',
    canActivate: [authGuard, passwordChangeGuard, onboardingGuard],
    loadComponent: () =>
      import('./pages/dashboard/dashboard.component').then(
        (m) => m.DashboardComponent,
      ),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./pages/dashboard/dashboard-overview.component').then(
            (m) => m.DashboardOverviewComponent,
          ),
      },
      {
        path: 'crm/leads',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['crm/leads'] },
        loadComponent: () =>
          import('./pages/crm-support/leads.component').then(
            (m) => m.LeadsComponent,
          ),
      },
      {
        // Legacy path kept so existing bookmarks and deep links keep working.
        path: 'crm/tickets',
        redirectTo: 'crm/faults',
        pathMatch: 'full',
      },
      {
        path: 'crm/faults',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['crm/faults'] },
        loadComponent: () =>
          import('./pages/crm-support/faults/fault-list.component').then(
            (m) => m.FaultListComponent,
          ),
      },
      {
        path: 'crm/faults/sla-policies',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['crm/faults/sla-policies'] },
        loadComponent: () =>
          import('./pages/crm-support/faults/sla-policy.component').then(
            (m) => m.SlaPolicyComponent,
          ),
      },
      {
        path: 'crm/faults/:id',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['crm/faults'] },
        loadComponent: () =>
          import('./pages/crm-support/faults/fault-detail.component').then(
            (m) => m.FaultDetailComponent,
          ),
      },
      {
        path: 'workforce/employees',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/employees'] },
        loadComponent: () =>
          import('./pages/workforce/employees.component').then(
            (m) => m.EmployeesComponent,
          ),
      },
      {
        path: 'customers',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS.customers },
        loadComponent: () =>
          import('./pages/customers/customers.component').then(
            (m) => m.CustomersComponent,
          ),
      },
      {
        path: 'workforce/attendance',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/attendance'] },
        loadComponent: () =>
          import('./pages/workforce/attendance-logs.component').then(
            (m) => m.AttendanceLogsComponent,
          ),
      },
      {
        path: 'workforce/attendance-log',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/attendance-log'] },
        loadComponent: () =>
          import('./pages/workforce/attendance-daily-log.component').then(
            (m) => m.AttendanceDailyLogComponent,
          ),
      },
      {
        path: 'workforce/employee/:id',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/employees'] },
        loadComponent: () =>
          import('./pages/workforce/employee-details.component').then(
            (m) => m.EmployeeDetailsComponent,
          ),
      },
      {
        path: 'workforce/leaves',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/leaves'] },
        loadComponent: () =>
          import('./pages/workforce/leave-requests.component').then(
            (m) => m.LeaveRequestsComponent,
          ),
      },
      {
        path: 'workforce/visits',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/visits'] },
        loadComponent: () =>
          import('./pages/workforce/visits.component').then(
            (m) => m.VisitsComponent,
          ),
      },
      {
        path: 'network/map',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['network/map'] },
        loadComponent: () =>
          import('./pages/network/network-map.component').then(
            (m) => m.NetworkMapComponent,
          ),
      },
      {
        path: 'tracking/live',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['tracking/live'] },
        loadComponent: () =>
          import('./pages/tracking/live-tracking.component').then(
            (m) => m.LiveTrackingComponent,
          ),
      },
      {
        path: 'reports',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS.reports },
        loadComponent: () =>
          import('./pages/reports/reports.component').then(
            (m) => m.ReportsComponent,
          ),
      },
      {
        path: 'workforce/devices',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/devices'] },
        loadComponent: () =>
          import('./pages/workforce/device-management.component').then(
            (m) => m.DeviceManagementComponent,
          ),
      },
      {
        path: 'workforce/device-requests',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['workforce/device-requests'] },
        loadComponent: () =>
          import('./pages/workforce/device-change-requests.component').then(
            (m) => m.DeviceChangeRequestsComponent,
          ),
      },
      {
        path: 'finance/payroll',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['finance/payroll'] },
        loadComponent: () =>
          import('./pages/finance/payroll.component').then(
            (m) => m.PayrollComponent,
          ),
      },
      {
        path: 'finance/claims',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['finance/claims'] },
        loadComponent: () =>
          import('./pages/finance/claims.component').then(
            (m) => m.ClaimsComponent,
          ),
      },
      {
        path: 'settings/geofences',
        canActivate: [roleGuard],
        data: { permission: PAGE_PERMISSIONS['settings/geofences'] },
        loadComponent: () =>
          import('./pages/settings/geofences.component').then(
            (m) => m.GeofenceSettingsComponent,
          ),
      },
      {
        path: 'platform/tenants',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./pages/platform/tenants.component').then(
            (m) => m.TenantsComponent,
          ),
      },
      {
        path: 'platform/tenants/create',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./pages/platform/create-tenant.component').then(
            (m) => m.CreateTenantComponent,
          ),
      },
      {
        path: 'platform/tenants/:id',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./pages/platform/tenant-details.component').then(
            (m) => m.TenantDetailsComponent,
          ),
      },
      {
        path: 'platform/subscriptions',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./pages/platform/billing.component').then(
            (m) => m.BillingComponent,
          ),
      },
      {
        path: 'platform/settings',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./pages/platform/settings.component').then(
            (m) => m.PlatformSettingsComponent,
          ),
      },
      {
        path: 'rbac/roles',
        canActivate: [roleGuard],
        data: {
          roles: ['SUPER_ADMIN'],
          permission: PAGE_PERMISSIONS['rbac/roles'],
        },
        loadComponent: () =>
          import('./pages/rbac/rbac-roles.component').then(
            (m) => m.RbacRolesComponent,
          ),
      },
    ],
  },
  {
    path: '',
    redirectTo: '/dashboard',
    pathMatch: 'full',
  },
  // A mistyped or old address opens the dashboard instead of a blank page.
  { path: '**', redirectTo: '/dashboard' },
];
