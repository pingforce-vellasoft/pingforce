import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PayrollService } from './payroll.service';

type Args = ConstructorParameters<typeof PayrollService>;

function makeService(cycle: { status: string } | null) {
  const prisma = {
    payrollCycle: { findFirst: jest.fn().mockResolvedValue(cycle) },
    employee: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'done' }, { id: 'due' }, { id: 'unpaid' }]),
    },
    salaryStructure: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ employeeId: 'done' }, { employeeId: 'due' }]),
    },
    payslip: {
      findMany: jest.fn().mockResolvedValue([{ employeeId: 'done' }]),
    },
  };
  const queue = { addBulk: jest.fn().mockResolvedValue([]) };
  const service = new PayrollService(
    prisma as unknown as Args[0],
    queue as unknown as Args[1],
  );
  return { service, prisma, queue };
}

describe('PayrollService.generateCyclePayslips', () => {
  it('queues only people who are due one and reports the rest', async () => {
    const { service, prisma, queue } = makeService({ status: 'DRAFT' });
    await expect(service.generateCyclePayslips('t1', 'c1')).resolves.toEqual({
      queued: 1,
      alreadyDone: 1,
      withoutSalary: 1,
    });
    expect(queue.addBulk).toHaveBeenCalledWith([
      {
        name: 'generate-payslip',
        data: { tenantId: 't1', employeeId: 'due', payrollCycleId: 'c1' },
      },
    ]);
    expect(prisma.payrollCycle.findFirst.mock.calls[0][0].where).toEqual({
      id: 'c1',
      tenantId: 't1',
    });
  });

  it('refuses an unknown cycle and one that is no longer a draft', async () => {
    const missing = makeService(null);
    await expect(
      missing.service.generateCyclePayslips('t1', 'c1'),
    ).rejects.toThrow(NotFoundException);
    const approved = makeService({ status: 'APPROVED' });
    await expect(
      approved.service.generateCyclePayslips('t1', 'c1'),
    ).rejects.toThrow(BadRequestException);
    expect(approved.queue.addBulk).not.toHaveBeenCalled();
  });
});
