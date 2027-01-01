import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateTenantDto } from './create-tenant.dto';
import { UpdateProvisioningDto } from './update-provisioning.dto';
import { UpdateTenantDto } from './update-tenant.dto';

const fails = (type: new () => object, body: object): string[] =>
  validateSync(plainToInstance(type, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).map((e) => e.property);

describe('workspace forms', () => {
  // Exactly what the portal's Create Tenant page sends.
  const form = {
    name: 'Acme',
    code: '',
    contactEmail: 'a@acme.test',
    contactPhone: '1',
    industry: '',
    country: '',
    isAttendanceEnabled: false,
    maxFieldStaff: null,
    adminEmail: 'a@acme.test',
  };

  it('accepts the create form and refuses a bad address', () => {
    expect(fails(CreateTenantDto, form)).toEqual([]);
    expect(
      fails(CreateTenantDto, { ...form, adminEmail: 'not-an-email' }),
    ).toEqual(['adminEmail']);
    expect(fails(CreateTenantDto, { ...form, name: '' })).toEqual(['name']);
  });

  it('accepts a limit, no limit, but not zero', () => {
    const body = { isAttendanceEnabled: true };
    expect(fails(UpdateProvisioningDto, { ...body, maxFieldStaff: 5 })).toEqual(
      [],
    );
    expect(
      fails(UpdateProvisioningDto, { ...body, maxFieldStaff: null }),
    ).toEqual([]);
    expect(fails(UpdateProvisioningDto, { ...body, maxFieldStaff: 0 })).toEqual(
      ['maxFieldStaff'],
    );
  });

  it('lets an empty contact address stay but refuses a wrong one', () => {
    expect(fails(UpdateTenantDto, { contactEmail: '' })).toEqual([]);
    expect(fails(UpdateTenantDto, { contactEmail: null })).toEqual([]);
    expect(fails(UpdateTenantDto, { contactEmail: 'wrong' })).toEqual([
      'contactEmail',
    ]);
  });
});
