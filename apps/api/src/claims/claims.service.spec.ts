import { NotFoundException } from '@nestjs/common';
import { ClaimsService } from './claims.service';

describe('ClaimsService.submitClaim', () => {
  const dto = { expenseCategoryId: 'cat1', amount: 10, date: '2027-01-02' };

  function make(category: { id: string } | null) {
    const findCategory = jest.fn().mockResolvedValue(category);
    const create = jest.fn().mockResolvedValue({ id: 'c1' });
    const service = new ClaimsService(
      { create } as never,
      {
        employee: { findFirst: jest.fn().mockResolvedValue({ id: 'e1' }) },
        expenseCategory: { findFirst: findCategory },
      } as never,
      {} as never,
      {} as never,
    );
    return { service, create, findCategory };
  }

  it('refuses a category that is not in the workspace', async () => {
    const { service, create, findCategory } = make(null);
    await expect(service.submitClaim('t1', 'u1', dto)).rejects.toThrow(
      NotFoundException,
    );
    expect(findCategory.mock.calls[0][0].where).toEqual({
      id: 'cat1',
      tenantId: 't1',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('files the claim for the own employee record', async () => {
    const { service, create } = make({ id: 'cat1' });
    await service.submitClaim('t1', 'u1', dto);
    expect(create).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ employeeId: 'e1', status: 'PENDING' }),
    );
  });
});
