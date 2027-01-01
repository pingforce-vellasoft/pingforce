/** Whose records a permission covers (DataScope.md §4). */
export type PermissionReach = 'OWN' | 'TEAM' | 'ALL';

export interface ReachOption {
  readonly value: string;
  readonly label: string;
}

const OPTIONS: readonly ReachOption[] = [
  { value: 'OWN', label: 'Own records' },
  { value: 'TEAM', label: 'Own team' },
  { value: 'ALL', label: 'Everyone' },
];

/** Actions that never reach past the person who does them. */
const PERSONAL = ['CREATE', 'BIND', 'REQUEST_CHANGE', 'EXECUTE'];

export function hasReach(action: string): boolean {
  return !action.endsWith('_OWN') && !PERSONAL.includes(action);
}

/** A reach set elsewhere, such as BRANCH, stays visible and is kept. */
export function reachOptions(current?: string): readonly ReachOption[] {
  return !current || OPTIONS.some((option) => option.value === current)
    ? OPTIONS
    : [...OPTIONS, { value: current, label: current }];
}
