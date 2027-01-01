import { PayrollProcessor } from './payroll.processor';

type Args = ConstructorParameters<typeof PayrollProcessor>;
type Job = Parameters<PayrollProcessor['handleGeneratePayslip']>[0];

describe('PayrollProcessor', () => {
  it('pays late days in full and half days and half-day leave by half', async () => {
    const create = jest.fn().mockResolvedValue({});
    const prisma = {
      payrollCycle: {
        findUnique: jest.fn().mockResolvedValue({ month: 12, year: 2026 }),
      },
      salaryStructure: {
        findFirst: jest.fn().mockResolvedValue({
          basicPay: 22000,
          hra: 0,
          specialAllowance: 0,
          standardDeductions: 0,
        }),
      },
      attendance: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { status: 'PRESENT' },
            { status: 'LATE' },
            { status: 'HALF_DAY' },
          ]),
      },
      leaveRequest: {
        findMany: jest.fn().mockResolvedValue([
          {
            startDate: new Date('2026-12-10'),
            endDate: new Date('2026-12-10'),
            duration: 'FIRST_HALF',
          },
          {
            startDate: new Date('2026-12-14'),
            endDate: new Date('2026-12-15'),
            duration: 'FULL_DAY',
          },
        ]),
      },
      payslip: { create },
    };
    const processor = new PayrollProcessor(prisma as unknown as Args[0]);

    await processor.handleGeneratePayslip({
      data: { tenantId: 't1', employeeId: 'e1', payrollCycleId: 'c1' },
    } as Job);

    // 1 + 1 + 0.5 worked and 0.5 + 2 on paid leave = 5 of 22 days.
    expect(create.mock.calls[0][0].data.netPay).toBe(5000);
  });
});
