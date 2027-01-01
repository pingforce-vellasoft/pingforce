import { PunchDto } from '../dto/attendance.dto';

export class PunchCommand {
  constructor(
    public readonly user: {
      userId: string;
      tenantId: string;
      /** Whether the workspace has the attendance module. */
      isAttendanceEnabled?: boolean;
    },
    public readonly dto: PunchDto,
  ) {}
}
