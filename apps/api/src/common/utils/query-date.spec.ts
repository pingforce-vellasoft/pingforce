import { BadRequestException } from '@nestjs/common';
import { queryDate } from './query-date';

describe('queryDate', () => {
  it('reads a date and leaves a missing one out', () => {
    expect(queryDate('from', '2027-01-02')?.toISOString()).toBe(
      '2027-01-02T00:00:00.000Z',
    );
    expect(queryDate('from', undefined)).toBeUndefined();
    expect(queryDate('from', '')).toBeUndefined();
  });

  it('refuses text that is not a date', () => {
    expect(() => queryDate('from', 'notadate')).toThrow(BadRequestException);
  });
});
