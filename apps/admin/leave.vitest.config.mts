import { defineConfig } from 'vitest/config';

// Small opt-in portal checks; does not start Angular/Nx or build the application.
export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'apps/admin/src/app/pages/workforce/leave.service.spec.ts',
      'apps/admin/src/app/pages/workforce/employee-details.service.spec.ts',
      'apps/admin/src/app/pages/workforce/attendance-log-row.spec.ts',
      'apps/admin/src/app/pages/dashboard/dashboard-kpis.spec.ts',
      'apps/admin/src/app/core/services/portal-messages.spec.ts',
      'apps/admin/src/app/core/auth/page-access.spec.ts',
      'apps/admin/src/app/core/local-date-time.spec.ts',
      'apps/admin/src/app/core/password-rules.spec.ts',
      'apps/admin/src/app/pages/network/history-label.spec.ts',
      'apps/admin/src/app/pages/network/pick-option.spec.ts',
      'apps/admin/src/app/core/all-pages.spec.ts',
      'apps/admin/src/app/pages/rbac/permission-reach.spec.ts',
    ],
    maxWorkers: 1,
    fileParallelism: false,
  },
});
