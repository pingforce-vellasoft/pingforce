import { describe, it, expect } from 'vitest';
import { buildKpiTiles } from './dashboard-kpis';
import type { KpiSummary } from '../../core/services/reports.service';

const summary: KpiSummary = {
  generatedAt: '2026-12-31T00:00:00Z',
  workforce: { activeEmployees: 7, presentToday: 0, attendanceRate: 0 },
  visits: { active: 1, completedToday: 0, overdue: 2 },
  leaves: { pending: 0 },
  customers: { active: 1 },
  faults: { open: 1, slaBreached: 0 },
  leads: { newLast30Days: 0, convertedLast30Days: 0, conversionRate: null },
};
const values = (kpi: KpiSummary | null) =>
  Object.fromEntries(buildKpiTiles(kpi).map((t) => [t.id, t.value]));

describe('dashboard tiles', () => {
  it('show the workspace figures, zero included', () => {
    expect(values(summary)).toEqual({
      workforce: '7',
      leaves: '0',
      attendance: '0%',
      customers: '1',
      visits: '1',
    });
  });

  it('show a dash, never a number, when the figures are unknown', () => {
    expect(new Set(Object.values(values(null)))).toEqual(new Set(['—']));
  });

  it('leave out customers for a caller who sees only a team', () => {
    expect(values({ ...summary, customers: null })).not.toHaveProperty(
      'customers',
    );
  });
});
