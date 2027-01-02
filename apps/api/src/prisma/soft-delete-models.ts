/**
 * Models whose queries get a `deletedAt: null` filter. Each one must have a
 * `deletedAt` column, or every read of it fails.
 */
export const softDeleteModels = [
  'Tenant',
  'User',
  'Company',
  'Department',
  'Designation',
  'Branch',
  'LeaveType',
  'Employee',
  'Customer',
  'PipelineStage',
  'LeadStatus',
  'Lead',
  'Shift',
  'Attendance',
  'AttendanceSession',
  'Team',
  'LeadSource',
  'Campaign',
  'LeadPriority',
  'AttendancePolicy',
  'LeaveBalance',
  'LeaveRequest',
  'AttendanceBreak',
  'AttendanceCorrection',
  'ShiftAssignment',
  'Geofence',
  'Visit',
  'VisitNote',
];
