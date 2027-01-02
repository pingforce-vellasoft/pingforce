import { describe, expect, it } from 'vitest';
import { matchOptions } from './pick-option';

const options = [
  { id: '1', label: 'C-1 — Asha Stores' },
  { id: '2', label: 'C-2 — Balaji Traders' },
];

describe('matchOptions', () => {
  it('finds by code or name, ignoring case and outer spaces', () => {
    expect(matchOptions(options, ' asha ').map((o) => o.id)).toEqual(['1']);
    expect(matchOptions(options, 'c-2').map((o) => o.id)).toEqual(['2']);
  });

  it('offers everything for empty text, up to the limit', () => {
    expect(matchOptions(options, '')).toHaveLength(2);
    expect(matchOptions(options, '', 1)).toHaveLength(1);
  });
});
