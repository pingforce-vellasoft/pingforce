/** One attendance session as GET /attendance/logs returns it. */
export interface AttendanceLogRow {
  readonly id: string;
  readonly punchIn: string;
  readonly punchOut: string | null;
  readonly attendanceMethod?: string;
  readonly employee: {
    readonly id: string;
    readonly employeeCode: string;
    readonly firstName: string;
    readonly lastName: string;
    readonly department?: { readonly name: string } | null;
    readonly shortfallDays?: number;
    readonly leaveBalance?: number;
  };
}

export function employeeName(row: AttendanceLogRow): string {
  const { firstName, lastName, employeeCode } = row.employee;
  return `${firstName} ${lastName}`.trim() || employeeCode;
}

export function employeeInitials(row: AttendanceLogRow): string {
  return employeeName(row)
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function workedMs(row: AttendanceLogRow): number | null {
  if (!row.punchOut) return null;
  return new Date(row.punchOut).getTime() - new Date(row.punchIn).getTime();
}

export function durationLabel(row: AttendanceLogRow): string {
  const ms = workedMs(row);
  if (ms === null) return 'Active';
  const minutes = Math.floor(ms / 60_000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function durationClass(row: AttendanceLogRow): string {
  const ms = workedMs(row);
  if (ms === null) return 'duration-active';
  const hours = ms / 3_600_000;
  if (hours >= 8) return 'duration-good';
  if (hours >= 4) return 'duration-half';
  return 'duration-bad';
}
