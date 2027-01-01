import { ConflictException } from '@nestjs/common';
import { PlansService } from './plans.service';

describe('PlansService.remove', () => {
  const build = (running: number) => {
    const prisma = {
      plan: {
        findFirst: jest.fn().mockResolvedValue({ id: 'p1' }),
        update: jest.fn().mockResolvedValue({ id: 'p1' }),
      },
      tenantSubscription: { count: jest.fn().mockResolvedValue(running) },
    };
    return { prisma, service: new PlansService(prisma as never) };
  };

  it('keeps a plan that still has running subscriptions', async () => {
    const { prisma, service } = build(2);
    await expect(service.remove('p1')).rejects.toThrow(ConflictException);
    expect(prisma.plan.update).not.toHaveBeenCalled();
  });

  it('soft-deletes an unused plan', async () => {
    const { prisma, service } = build(0);
    await service.remove('p1', 'u1');
    expect(prisma.plan.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isActive: false, updatedBy: 'u1' }),
      }),
    );
  });
});
