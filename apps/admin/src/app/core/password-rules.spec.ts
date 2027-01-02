import { describe, expect, it } from 'vitest';
import { PASSWORD_RULES, strongPassword } from './password-rules';

const broken = (password: string) =>
  PASSWORD_RULES.filter((rule) => !rule.test(password)).map((r) => r.text);

describe('password rules', () => {
  it('names exactly the rule that is broken', () => {
    expect(broken('Abcdefghijk!')).toEqual(['A number (0-9)']);
    expect(broken('abcdefghij1!')).toEqual(['A capital letter (A-Z)']);
    expect(broken('ABCDEFGHIJ1!')).toEqual(['A small letter (a-z)']);
    expect(broken('Abcdefghijk1')).toEqual([
      'A special character, such as ! or #',
    ]);
    expect(broken('Abcdef1!')).toEqual(['At least 12 characters']);
  });

  it('accepts a password that keeps every rule', () => {
    expect(strongPassword({ value: 'Abcdefghij1!' })).toBeNull();
    expect(strongPassword({ value: '' })).toEqual({ weakPassword: true });
  });
});
