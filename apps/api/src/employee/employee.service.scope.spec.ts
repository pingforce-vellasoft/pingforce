import { NotFoundException } from '@nestjs/common';
import { EmployeeService } from './employee.service';
import type { ResolvedDataScope } from '../rbac/rbac.service';

/**
 * Single-record employee routes honour the caller's EMPLOYEES data scope
 * (DataScope.md §9), the same as the list: out of scope is a 404.
 */
type Args = ConstructorParameters<typeof EmployeeService>;

function makeService(scope: ResolvedDataScope) {
  const repository = {
    findOneWithRelations: jest.fn().mockResolvedValue({ id: 'e-in' }),
    update: jest.fn().mockResolvedValue({ id: 'e-in' }),
    delete: jest.fn().mockResolvedValue({ id: 'e-in' }),
  };
  const rbac = { resolveScopeIds: jest.fn().mockResolvedValue(scope) };
  const prisma = {
    employee: { findFirst: jest.fn().mockResolvedValue(null) },
    user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const service = new EmployeeService(
    repository as unknown as Args[0],
    rbac as unknown as Args[1],
    prisma as unknown as Args[2],
    {} as Args[3],
  );
  return { service, repository, rbac, prisma };
}

const team: ResolvedDataScope = {
  kind: 'IDS',
  employeeIds: ['e-in'],
  userIds: ['u-in'],
};

describe('EmployeeService single-record data scope', () => {
  it('ALL scope reads any employee of the tenant', async () => {
    const { service, rbac } = makeService({ kind: 'ALL' });
    await expect(service.findOne('t1', 'e-out', 'u1')).resolves.toEqual({
      id: 'e-in',
    });
    expect(rbac.resolveScopeIds).toHaveBeenCalledWith('t1', 'u1', 'EMPLOYEES', [
      'READ',
    ]);
  });

  it('TEAM scope reads a team member', async () => {
    const { service } = makeService(team);
    await expect(service.findOne('t1', 'e-in', 'u1')).resolves.toBeTruthy();
  });

  it('TEAM scope cannot read outside the team', async () => {
    const { service, repository } = makeService(team);
    await expect(service.findOne('t1', 'e-out', 'u1')).rejects.toThrow(
      NotFoundException,
    );
    expect(repository.findOneWithRelations).not.toHaveBeenCalled();
  });

  it('TEAM scope cannot update outside the team', async () => {
    const { service, repository, rbac } = makeService(team);
    await expect(
      service.update('t1', 'e-out', { firstName: 'X' }, 'u1'),
    ).rejects.toThrow(NotFoundException);
    expect(repository.update).not.toHaveBeenCalled();
    expect(rbac.resolveScopeIds).toHaveBeenCalledWith('t1', 'u1', 'EMPLOYEES', [
      'UPDATE',
    ]);
  });

  it('TEAM scope cannot delete outside the team', async () => {
    const { service, repository } = makeService(team);
    await expect(service.remove('t1', 'e-out', 'u1')).rejects.toThrow(
      NotFoundException,
    );
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('TEAM scope cannot re-invite outside the team', async () => {
    const { service, prisma } = makeService(team);
    await expect(service.invite('t1', 'e-out', 'u1')).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.employee.findFirst).not.toHaveBeenCalled();
  });

  it('NONE scope is denied even for an existing id', async () => {
    const { service } = makeService({ kind: 'NONE' });
    await expect(service.findOne('t1', 'e-in', 'u1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('deleting an employee deactivates their login and ends sessions', async () => {
    const { service, prisma } = makeService({ kind: 'ALL' });
    prisma.employee.findFirst.mockResolvedValue({ userId: 'u-emp' });
    await service.remove('t1', 'e-in', 'u1');
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u-emp', tenantId: 't1' },
      data: { status: 'INACTIVE', tokenVersion: { increment: 1 } },
    });
  });

  it('employment status follows onto the login', async () => {
    const { service, prisma } = makeService({ kind: 'ALL' });
    prisma.employee.findFirst.mockResolvedValue({ userId: 'u-emp' });
    await service.update(
      't1',
      'e-in',
      { employmentStatus: 'TERMINATED' },
      'u1',
    );
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { status: 'INACTIVE', tokenVersion: { increment: 1 } },
      }),
    );
    await service.update('t1', 'e-in', { employmentStatus: 'ACTIVE' }, 'u1');
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { status: 'ACTIVE' } }),
    );
  });

  it('an edit that does not touch employment status leaves the login alone', async () => {
    const { service, prisma } = makeService({ kind: 'ALL' });
    await service.update('t1', 'e-in', { firstName: 'X' }, 'u1');
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
});

describe('EmployeeService guards', () => {
  const own = { id: 'e-in', userId: 'u1' };

  it('refuses to deactivate or delete the own account', async () => {
    const { service, repository, prisma } = makeService({ kind: 'ALL' });
    prisma.employee.findFirst.mockResolvedValue(own);
    await expect(
      service.update('t1', 'e-in', { employmentStatus: 'INACTIVE' }, 'u1'),
    ).rejects.toThrow('You cannot deactivate your own account');
    await expect(service.remove('t1', 'e-in', 'u1')).rejects.toThrow(
      'You cannot delete your own account',
    );
    expect(prisma.employee.findFirst).toHaveBeenCalledWith({
      where: { id: 'e-in', tenantId: 't1' },
      select: { userId: true },
    });
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('empties the joining date on null and keeps it when left out', async () => {
    const { service, repository } = makeService({ kind: 'ALL' });
    await service.update('t1', 'e-in', { joiningDate: null as never }, 'u1');
    await service.update('t1', 'e-in', { firstName: 'X' }, 'u1');
    expect(repository.update.mock.calls[0][2].joiningDate).toBeNull();
    expect(repository.update.mock.calls[1][2].joiningDate).toBeUndefined();
  });

  it('names a taken employee code, deleted employees included', async () => {
    const { service, prisma } = makeService({ kind: 'ALL' });
    prisma.employee.findFirst.mockResolvedValue(own);
    await expect(
      service.create('t1', {
        employeeCode: 'E-1',
        firstName: 'A',
        lastName: 'B',
      }),
    ).rejects.toThrow('Employee code E-1 is already used');
    expect(prisma.employee.findFirst.mock.calls[0][0].where.deletedAt).toEqual(
      {},
    );
  });

  it('refuses a manager from another tenant', async () => {
    const { service, repository, prisma } = makeService({ kind: 'ALL' });
    await expect(
      service.update('t1', 'e-in', { reportingManagerId: 'e-other' }, 'u1'),
    ).rejects.toThrow('Invalid reportingManagerId for this tenant');
    expect(prisma.employee.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'e-other',
      tenantId: 't1',
    });
    expect(repository.update).not.toHaveBeenCalled();
  });
});
