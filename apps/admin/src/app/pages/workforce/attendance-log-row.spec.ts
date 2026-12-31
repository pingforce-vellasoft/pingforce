import { describe, it, expect } from 'vitest';
import {
  AttendanceLogRow,
  durationClass,
  durationLabel,
  employeeInitials,
  employeeName,
} from './attendance-log-row';

const row = (punchOut: string | null): AttendanceLogRow => ({
  id: 's1',
  punchIn: '2026-08-03T02:51:36Z',
  punchOut,
  employee: {
    id: 'e1',
    employeeCode: 'GATETEST-01',
    firstName: 'Gate',
    lastName: 'Walker',
  },
});

describe('attendance log row', () => {
  it('names the employee from the employee record', () => {
    expect(employeeName(row(null))).toBe('Gate Walker');
    expect(employeeInitials(row(null))).toBe('GW');
  });

  it('is active only while there is no check-out', () => {
    expect(durationLabel(row(null))).toBe('Active');
    expect(durationClass(row(null))).toBe('duration-active');
    expect(durationLabel(row('2026-08-03T02:55:48Z'))).toBe('0h 4m');
    // A check-out in the same minute is still a closed session.
    expect(durationLabel(row('2026-08-03T02:51:36Z'))).toBe('0h 0m');
    expect(durationClass(row('2026-08-03T11:00:00Z'))).toBe('duration-good');
  });
});
