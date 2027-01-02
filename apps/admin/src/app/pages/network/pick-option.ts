export interface PickOption {
  id: string;
  label: string;
}

/** Options whose label contains the typed text; capped so the list stays fast. */
export function matchOptions(
  options: readonly PickOption[],
  text: string,
  limit = 50,
): PickOption[] {
  const term = text.trim().toLowerCase();
  return options
    .filter((o) => o.label.toLowerCase().includes(term))
    .slice(0, limit);
}
