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

describe('AttendanceAdminService adjusting an open session', () => {
  it('closes the session when it is given a check-out', async () => {
    const update = jest.fn().mockResolvedValue({});
    const tx = {
      attendanceSession: { update, findMany: jest.fn().mockResolvedValue([]) },
      attendance: { update: jest.fn(), findUnique: jest.fn() },
      attendanceCorrection: { create: jest.fn() },
    };
    const service = new AttendanceAdminService(
      {
        attendanceSession: {
          findFirst: jest.fn().mockResolvedValue({
            id: 's1',
            attendanceId: 'a1',
            employeeId: 'emp-1',
            punchIn: new Date('2026-01-01T09:00:00Z'),
            punchOut: null,
          }),
        },
        $transaction: (run: (t: typeof tx) => unknown) => run(tx),
      } as never,
      { log: jest.fn() } as never,
      {
        resolveScopeIds: jest.fn().mockResolvedValue({ kind: 'ALL' }),
      } as never,
    );
    await service.adjustSessionTimes({ tenantId: 't1', userId: 'u1' }, {
      sessionId: 's1',
      punchOut: '2026-01-01T17:00:00Z',
      reason: 'Forgot to check out',
    } as never);
    expect(update.mock.calls[0][0].data.sessionStatus).toBe('CHECKED_OUT');
  });
});
