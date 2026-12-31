import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { IPrismaService } from '@pingforce-monorepo/shared';
import { Queue } from 'bull';
import { InjectQueue } from '@nestjs/bull';
import { CreateSalaryStructureDto } from './dto/create-salary-structure.dto';
import { CreatePayrollCycleDto } from './dto/create-payroll-cycle.dto';
import { settlesWithin } from '../common/utils/settles-within';

const QUEUE_WAIT_MS = 5000;

@Injectable()
export class PayrollService {
  private readonly logger = new Logger(PayrollService.name);

  constructor(
    @Inject('IPrismaService')
    private readonly prisma: IPrismaService,
    @InjectQueue('payroll') private payrollQueue: Queue,
  ) {}

  async createStructure(tenantId: string, dto: CreateSalaryStructureDto) {
    // Validate the employee belongs to this tenant before writing
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in this tenant');
    }

    return this.prisma.salaryStructure.create({
      data: {
        tenantId,
        employeeId: dto.employeeId,
        basicPay: dto.basicPay,
        hra: dto.hra,
        specialAllowance: dto.specialAllowance,
        standardDeductions: dto.standardDeductions,
      },
    });
  }

  async createCycle(tenantId: string, dto: CreatePayrollCycleDto) {
    return this.prisma.payrollCycle.create({
      data: {
        tenantId,
        month: dto.month,
        year: dto.year,
        status: 'DRAFT',
      },
    });
  }

  async getCycles(tenantId: string, skip = 0, take = 50) {
    return this.prisma.payrollCycle.findMany({
      where: { tenantId },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      skip,
      // `take` is client-supplied; cap it like the other list endpoints.
      take: Math.min(take, 200),
    });
  }

  async getPayslips(
    tenantId: string,
    payrollCycleId: string,
    skip?: number,
    take?: number,
  ) {
    return this.prisma.payslip.findMany({
      where: {
        tenantId,
        payrollCycleId,
      },
      include: {
        employee: true,
      },
      skip,
      take,
    });
  }

  /**
   * Queues a payslip for every active employee who has a salary structure and
   * no payslip in this cycle yet. The counts say who was left out, so the
   * caller never has to assume that everyone was covered.
   */
  async generateCyclePayslips(
    tenantId: string,
    payrollCycleId: string,
  ): Promise<{ queued: number; alreadyDone: number; withoutSalary: number }> {
    const cycle = await this.prisma.payrollCycle.findFirst({
      where: { id: payrollCycleId, tenantId },
      select: { status: true },
    });
    if (!cycle) throw new NotFoundException('Payroll cycle not found');
    if (cycle.status !== 'DRAFT') {
      throw new BadRequestException(
        'Payslips can only be generated for a draft cycle',
      );
    }

    const [employees, structures, payslips] = await Promise.all([
      this.prisma.employee.findMany({
        where: { tenantId, employmentStatus: 'ACTIVE', deletedAt: null },
        select: { id: true },
      }),
      this.prisma.salaryStructure.findMany({
        where: { tenantId },
        select: { employeeId: true },
      }),
      this.prisma.payslip.findMany({
        where: { tenantId, payrollCycleId },
        select: { employeeId: true },
      }),
    ]);
    const paid = new Set(
      structures.map((s: { employeeId: string }) => s.employeeId),
    );
    const done = new Set(
      payslips.map((p: { employeeId: string }) => p.employeeId),
    );
    const open = employees.filter((e: { id: string }) => !done.has(e.id));
    const due = open.filter((e: { id: string }) => paid.has(e.id));

    if (due.length > 0) {
      const added = this.payrollQueue.addBulk(
        due.map((e: { id: string }) => ({
          name: 'generate-payslip',
          data: { tenantId, employeeId: e.id, payrollCycleId },
        })),
      );
      if (!(await settlesWithin(added, QUEUE_WAIT_MS))) {
        throw new ServiceUnavailableException(
          'Payslip generation is delayed. Check the payroll cycle before trying again.',
        );
      }
      await added;
    }
    this.logger.log(
      `Queued ${due.length} payslip(s) for payroll cycle ${payrollCycleId}`,
    );
    return {
      queued: due.length,
      alreadyDone: employees.length - open.length,
      withoutSalary: open.length - due.length,
    };
  }

  async generatePayslip(
    tenantId: string,
    employeeId: string,
    payrollCycleId: string,
  ) {
    // Enqueue job for background processing
    const added = this.payrollQueue.add('generate-payslip', {
      tenantId,
      employeeId,
      payrollCycleId,
    });
    if (!(await settlesWithin(added, QUEUE_WAIT_MS))) {
      throw new ServiceUnavailableException(
        'Payslip generation is delayed. Check the payroll cycle before trying again.',
      );
    }
    const job = await added;

    this.logger.log(
      `Enqueued payroll generation job ${job.id} for employee ${employeeId}`,
    );

    return {
      message: 'Payslip generation enqueued',
      jobId: job.id,
    };
  }
}
