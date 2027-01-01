import { describe, expect, it } from 'vitest';
import { toLocalInput } from './local-date-time';

describe('toLocalInput', () => {
  it('means the same moment when the field is read back', () => {
    const moment = '2027-01-01T20:52:00.000Z';
    expect(new Date(toLocalInput(moment)).toISOString()).toBe(moment);
  });

  it('shows the local hour, whatever the time zone', () => {
    const date = new Date(2027, 0, 1, 23, 5);
    expect(toLocalInput(date)).toBe('2027-01-01T23:05');
  });

  it('is empty without a time', () => {
    expect(toLocalInput(null)).toBe('');
  });
});
