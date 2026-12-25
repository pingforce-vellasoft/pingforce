import { BadRequestException } from '@nestjs/common';
import { queryInt } from './query-int';

describe('queryInt', () => {
  it.each([undefined, ''])('treats %p as not given', (value) => {
    expect(queryInt('take', value)).toBeUndefined();
  });

  it.each([
    ['0', 0],
    ['25', 25],
  ])('reads %p', (value, expected) => {
    expect(queryInt('take', value)).toBe(expected);
  });

  it.each(['take', 'NaN', '-1', '1.5', '10abc', '1e3', ' ', '2147483648'])(
    'rejects %p with a 400',
    (value) => {
      expect(() => queryInt('take', value)).toThrow(BadRequestException);
    },
  );

  it('rejects a repeated parameter', () => {
    expect(() => queryInt('take', ['1', '2'])).toThrow(BadRequestException);
  });

  it('applies the given range', () => {
    expect(() => queryInt('page', '0', { min: 1 })).toThrow(
      'page must be a whole number from 1',
    );
    expect(() => queryInt('months', '121', { max: 120 })).toThrow('120');
  });
});
