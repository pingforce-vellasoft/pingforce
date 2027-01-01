import { Prisma } from '@prisma/client';
import { IPrismaService } from '@pingforce-monorepo/shared';
import {
  LeaveRepository,
  LeaveTransactionRepository,
} from './leave.repository';

describe('Leave repository transactions', () => {
  it('uses serializable isolation and bounded timeout', async () => {
    const prisma = {
      $transaction: jest.fn().mockImplementation(async (work) => work({})),
    };
    const repo = new LeaveRepository(prisma as unknown as IPrismaService);
    expect(await repo.transaction(async () => 'done')).toBe('done');
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: 'Serializable',
        timeout: 15000,
      }),
    );
  });
  it('retries a serialization failure, but never endlessly', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('Conflict', {
      code: 'P2034',
      clientVersion: '7',
    });
    const prisma = { $transaction: jest.fn().mockRejectedValue(conflict) };
    const repo = new LeaveRepository(prisma as unknown as IPrismaService);
    await expect(repo.transaction(async () => undefined)).rejects.toBe(
      conflict,
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });
  it('does not retry a business validation failure', async () => {
    const error = new Error('Insufficient balance');
    const prisma = { $transaction: jest.fn().mockRejectedValue(error) };
    await expect(
      new LeaveRepository(prisma as unknown as IPrismaService).transaction(
        async () => undefined,
      ),
    ).rejects.toBe(error);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
  it('cannot override tenant and deletion filters in list queries', async () => {
    const client = {
      leaveRequest: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const repo = new LeaveTransactionRepository(
      client as unknown as Prisma.TransactionClient,
    );
    await repo.list('t1', { tenantId: 't2' }, 0, 25);
    expect(client.leaveRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ tenantId: 't1', deletedAt: null }, { tenantId: 't2' }],
        },
      }),
    );
  });
  it('uses tenant-scoped compare-and-set for a state transition', async () => {
    const client = {
      leaveRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const repo = new LeaveTransactionRepository(
      client as unknown as Prisma.TransactionClient,
    );
    await repo.update('t1', 'r1', 'PENDING', { status: 'APPROVED' });
    expect(client.leaveRequest.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 't1', id: 'r1', status: 'PENDING', deletedAt: null },
      data: { status: 'APPROVED' },
    });
  });

  describe('openYear', () => {
    const row = (id: string, totalDays: number) => ({
      id,
      tenantId: 't1',
      employeeId: 'e1',
      leaveTypeId: id,
      totalDays,
    });

    it("repeats last year's entitlement without the unused days", async () => {
      const leaveBalance = {
        findMany: jest.fn().mockResolvedValue([row('a', 12), row('s', 6)]),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      };
      const repo = new LeaveTransactionRepository({
        leaveBalance,
      } as unknown as Prisma.TransactionClient);
      expect(
        await repo.openYear(2027, { tenantId: 't1', employeeId: 'e1' }),
      ).toBe(2);
      expect(leaveBalance.findMany.mock.calls[0][0].where).toEqual({
        tenantId: 't1',
        employeeId: 'e1',
        year: 2026,
        deletedAt: null,
        employee: { deletedAt: null },
        leaveType: { deletedAt: null },
      });
      expect(leaveBalance.createMany).toHaveBeenCalledWith({
        data: [
          {
            tenantId: 't1',
            employeeId: 'e1',
            leaveTypeId: 'a',
            year: 2027,
            totalDays: 12,
            availableDays: 12,
          },
          {
            tenantId: 't1',
            employeeId: 'e1',
            leaveTypeId: 's',
            year: 2027,
            totalDays: 6,
            availableDays: 6,
          },
        ],
        skipDuplicates: true,
      });
    });

    it('continues after a full batch and writes nothing when none are left', async () => {
      const full = Array.from({ length: 1000 }, (_, i) => row(`r${i}`, 12));
      const leaveBalance = {
        findMany: jest
          .fn()
          .mockResolvedValueOnce(full)
          .mockResolvedValueOnce([]),
        createMany: jest.fn().mockResolvedValue({ count: 1000 }),
      };
      const repo = new LeaveTransactionRepository({
        leaveBalance,
      } as unknown as Prisma.TransactionClient);
      expect(await repo.openYear(2027)).toBe(1000);
      expect(leaveBalance.findMany.mock.calls[1][0]).toEqual(
        expect.objectContaining({ cursor: { id: 'r999' }, skip: 1 }),
      );
      expect(leaveBalance.createMany).toHaveBeenCalledTimes(1);
    });
  });
});
