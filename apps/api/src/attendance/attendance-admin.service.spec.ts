import { NotFoundException } from '@nestjs/common';
import { AttendanceAdminService } from './attendance-admin.service';

describe('AttendanceAdminService team limits', () => {
  it('does not correct the attendance of another team', async () => {
    const prisma = {
      attendanceSession: {
        findFirst: jest.fn().mockResolvedValue({ employeeId: 'emp-2' }),
      },
      attendance: {
        findFirst: jest.fn().mockResolvedValue({ employeeId: 'emp-2' }),
      },
      $transaction: jest.fn(),
    };
    const rbac = {
      resolveScopeIds: jest.fn().mockResolvedValue({
        kind: 'IDS',
        employeeIds: ['emp-1'],
        userIds: ['user-1'],
      }),
    };
    const service = new AttendanceAdminService(
      prisma as never,
      {} as never,
      rbac as never,
    );
    const manager = { tenantId: 't1', userId: 'user-1' };
    await expect(
      service.adjustSessionTimes(manager, {
        sessionId: 's1',
        punchIn: '2026-01-01T09:00:00Z',
      } as never),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.overrideDayStatus(manager, {
        attendanceId: 'a1',
        status: 'ABSENT',
      } as never),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
