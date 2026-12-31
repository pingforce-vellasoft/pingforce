import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';

export interface PayrollCycle {
  id: string;
  month: number;
  year: number;
  status: string;
  createdAt: string;
}

export interface ExpenseClaim {
  id: string;
  amount: number;
  date: string;
  expenseCategory: { name: string };
  status: string;
  receiptUrl?: string;
  createdAt: string;
  employee: {
    firstName: string;
    lastName: string;
    employeeCode: string;
  };
}

export interface PayslipRun {
  queued: number;
  alreadyDone: number;
  withoutSalary: number;
}

export function payslipRunMessage(run: PayslipRun): string {
  const parts = [
    run.queued > 0
      ? `Payslips queued for ${run.queued} employee(s).`
      : 'No payslips were queued.',
  ];
  if (run.alreadyDone > 0) parts.push(`${run.alreadyDone} already done.`);
  if (run.withoutSalary > 0)
    parts.push(`${run.withoutSalary} have no salary set up.`);
  return parts.join(' ');
}

/** The server's own reason for a refusal, or the fallback. */
export function apiErrorText(err: unknown, fallback: string): string {
  const message = (err as { error?: { message?: unknown } } | null)?.error
    ?.message;
  if (Array.isArray(message)) return message.join('. ');
  return typeof message === 'string' && message ? message : fallback;
}

@Injectable({
  providedIn: 'root',
})
export class FinanceService {
  private http = inject(HttpClient);

  getPayrollCycles(skip = 0, take = 50) {
    return this.http.get<PayrollCycle[]>(
      `/api/v1/payroll/cycles?skip=${skip}&take=${take}`,
    );
  }

  /** Queues payslips for everyone in the cycle who can have one. */
  generatePayslips(payrollCycleId: string) {
    return this.http.post<PayslipRun>(
      `/api/v1/payroll/cycle/${payrollCycleId}/generate-payslips`,
      {},
    );
  }

  getPendingClaims(skip = 0, take = 50) {
    return this.http.get<ExpenseClaim[]>(
      `/api/v1/claims/pending?skip=${skip}&take=${take}`,
    );
  }

  processClaim(claimId: string, status: string, notes?: string) {
    return this.http.post<{ status: string }>(
      `/api/v1/claims/${claimId}/process`,
      {
        status,
        notes,
      },
    );
  }
}
