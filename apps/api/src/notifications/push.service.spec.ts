import { UnauthorizedException } from '@nestjs/common';
import { PushService } from './push.service';

type Deps = ConstructorParameters<typeof PushService>;

function makeService(activeSessions = 1) {
  const prisma = {
    session: {
      updateMany: jest.fn().mockResolvedValue({ count: activeSessions }),
    },
    deviceToken: { deleteMany: jest.fn(), upsert: jest.fn() },
    $transaction: jest.fn().mockResolvedValue([{ count: 1 }, { id: 'token' }]),
  };
  const service = new PushService(
    prisma as unknown as Deps[0],
    { get: () => undefined } as unknown as Deps[1],
  );
  return { service, prisma };
}

const owner = { userId: 'u2', tenantId: 't1', sessionId: 's2' };
const phone = { deviceId: 'phone-1', fcmToken: 'address-1' };

describe('PushService.registerDevice', () => {
  it('takes the phone over from its previous user', async () => {
    const { service, prisma } = makeService();
    await expect(service.registerDevice(owner, phone)).resolves.toEqual({
      id: 'token',
    });
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { fcmToken: 'address-1', userId: { not: 'u2' } },
    });
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { id: 's2', tenantId: 't1', userId: 'u2', revokedAt: null },
      data: { deviceId: 'phone-1' },
    });
  });

  it('refuses a session that has ended', async () => {
    const { service, prisma } = makeService(0);
    await expect(service.registerDevice(owner, phone)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
