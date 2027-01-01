/**
 * The local date and time as a `datetime-local` field holds it, for example
 * 2027-01-01T20:52. toISOString() alone gives UTC, hours off in India.
 */
export function toLocalInput(value: string | Date | null): string {
  if (!value) return '';
  const date = new Date(value);
  const local = date.getTime() - date.getTimezoneOffset() * 60_000;
  return new Date(local).toISOString().slice(0, 16);
}
