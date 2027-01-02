import { describe, expect, it } from 'vitest';
import { historyLabel } from './history-label';

const entry = (action: string, from?: string, to?: string) => ({
  id: 'h',
  action,
  previousStatus: from,
  newStatus: to,
  performedBy: 'u',
  performedAt: '2027-01-02T00:00:00Z',
});

describe('historyLabel', () => {
  it('shows a status change made by an edit', () => {
    expect(
      historyLabel(entry('UPDATED', 'ACTIVE', 'PENDING_INSTALLATION')),
    ).toBe('Details changed: active → pending installation');
  });

  it('leaves the status out when it did not change', () => {
    expect(historyLabel(entry('UPDATED', 'ACTIVE', 'ACTIVE'))).toBe(
      'Details changed',
    );
  });

  it('falls back to readable text for an unknown action', () => {
    expect(historyLabel(entry('PORT_SWAPPED'))).toBe('port swapped');
  });
});
