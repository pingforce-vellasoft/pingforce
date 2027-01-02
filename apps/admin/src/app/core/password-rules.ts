export interface PasswordRule {
  readonly text: string;
  readonly test: (password: string) => boolean;
}

/** Same rules as the API (password-policy.decorator.ts). */
export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    text: 'At least 12 characters',
    test: (p) => p.length >= 12 && p.length <= 128,
  },
  { text: 'A capital letter (A-Z)', test: (p) => /[A-Z]/.test(p) },
  { text: 'A small letter (a-z)', test: (p) => /[a-z]/.test(p) },
  { text: 'A number (0-9)', test: (p) => /[0-9]/.test(p) },
  {
    text: 'A special character, such as ! or #',
    test: (p) => /[^A-Za-z0-9]/.test(p),
  },
];

/** Angular validator: an error while any rule is broken. */
export function strongPassword(control: {
  value: unknown;
}): { weakPassword: true } | null {
  const password = String(control.value ?? '');
  return PASSWORD_RULES.every((rule) => rule.test(password))
    ? null
    : { weakPassword: true };
}
