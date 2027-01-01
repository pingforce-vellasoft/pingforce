import { describe, expect, it } from 'vitest';
import { hasReach, reachOptions } from './permission-reach';

describe('permission reach', () => {
  it('is offered for records of other people only', () => {
    expect(hasReach('READ')).toBe(true);
    expect(hasReach('APPROVE')).toBe(true);
    expect(hasReach('READ_OWN')).toBe(false);
    expect(hasReach('CREATE')).toBe(false);
  });

  it('keeps a reach the portal does not offer itself', () => {
    expect(reachOptions('TEAM')).toHaveLength(3);
    expect(reachOptions('BRANCH').map((o) => o.value)).toContain('BRANCH');
  });
});
