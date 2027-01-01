import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { apiErrorText, payslipRunMessage } from './finance.service';
import { portalRoute } from './notification-feed.service';
import { faultCustomerName } from './fault.service';

describe('portal messages', () => {
  it('a payslip run says who was left out', () => {
    expect(
      payslipRunMessage({ queued: 0, alreadyDone: 1, withoutSalary: 6 }),
    ).toBe('No payslips were queued. 1 already done. 6 have no salary set up.');
  });

  it('a failure shows the reason from the server, else the fallback', () => {
    expect(apiErrorText({ error: { message: 'Not allowed' } }, 'x')).toBe(
      'Not allowed',
    );
    expect(apiErrorText(new Error('network'), 'Try again')).toBe('Try again');
  });

  it('phone links open the matching portal page, unknown ones nothing', () => {
    expect(portalRoute('/faults/ab-1')).toBe('/dashboard/crm/faults/ab-1');
    expect(portalRoute('/leave')).toBe('/dashboard/workforce/leaves');
    expect(portalRoute('/visits/v-1')).toBe('/dashboard/workforce/visits');
    expect(portalRoute('//evil.example')).toBeNull();
  });

  it('a fault names its customer', () => {
    expect(faultCustomerName({ id: '1', legalName: 'Acme Ltd' })).toBe(
      'Acme Ltd',
    );
    expect(faultCustomerName(null)).toBe('—');
  });
});
