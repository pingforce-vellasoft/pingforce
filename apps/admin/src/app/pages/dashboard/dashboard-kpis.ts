import type { KpiSummary } from '../../core/services/reports.service';

export interface KpiTile {
  readonly id: string;
  readonly icon: string;
  readonly value: string;
  readonly label: string;
  readonly trendLabel?: string;
  readonly severity: 'normal' | 'warning' | 'critical';
  readonly route: string;
}

/**
 * Dashboard tiles from the workspace's own figures. Without a summary (still
 * loading, failed, or no access to reports) every value is a dash: an unknown
 * figure must never look like a real one.
 */
export function buildKpiTiles(kpi: KpiSummary | null): KpiTile[] {
  const show = (value: number | null | undefined): string =>
    value === null || value === undefined ? '—' : value.toLocaleString('en-IN');
  const pending = kpi?.leaves.pending ?? 0;
  const overdue = kpi?.visits.overdue ?? 0;
  const rate = kpi?.workforce.attendanceRate;

  const tiles: KpiTile[] = [
    {
      id: 'workforce',
      icon: 'groups',
      value: show(kpi?.workforce.activeEmployees),
      label: 'Active Employees',
      severity: 'normal',
      route: '/dashboard/workforce/employees',
    },
    {
      id: 'leaves',
      icon: 'event_busy',
      value: show(kpi?.leaves.pending),
      label: 'Pending Leaves',
      trendLabel: pending > 0 ? 'Waiting for a decision' : undefined,
      severity: pending > 0 ? 'warning' : 'normal',
      route: '/dashboard/workforce/leaves',
    },
    {
      id: 'attendance',
      icon: 'access_time',
      value: rate === null || rate === undefined ? '—' : `${rate}%`,
      label: 'Attendance Today',
      trendLabel: kpi
        ? `${show(kpi.workforce.presentToday)} of ${show(kpi.workforce.activeEmployees)} present`
        : undefined,
      severity: 'normal',
      route: '/dashboard/workforce/attendance',
    },
  ];
  if (!kpi || kpi.customers) {
    tiles.push({
      id: 'customers',
      icon: 'apartment',
      value: show(kpi?.customers?.active),
      label: 'Active Customers',
      severity: 'normal',
      route: '/dashboard/customers',
    });
  }
  tiles.push({
    id: 'visits',
    icon: 'where_to_vote',
    value: show(kpi?.visits.active),
    label: 'Visits in Progress',
    trendLabel: overdue > 0 ? `${show(overdue)} overdue` : undefined,
    severity: overdue > 0 ? 'critical' : 'normal',
    route: '/dashboard/workforce/visits',
  });
  return tiles;
}
