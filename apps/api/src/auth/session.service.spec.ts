import { SessionService } from './session.service';

type Deps = ConstructorParameters<typeof SessionService>;

function makeService(idle: { tenantId: string; userId: string } | null) {
  const findFirst = jest
    .fn()
    .mockResolvedValueOnce(idle)
    .mockResolvedValue({ id: 's1' });
  const prisma = {
    session: {
      findFirst,
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
      updateMany: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
    refreshToken: { updateMany: jest.fn() },
    deviceToken: { deleteMany: jest.fn() },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const service = new SessionService(
    prisma as unknown as Deps[0],
    { log: jest.fn().mockResolvedValue(undefined) } as unknown as Deps[1],
    { markLogout: jest.fn(), markLogoutAll: jest.fn() } as unknown as Deps[2],
  );
  return { service, prisma };
}

describe('SessionService idle portal sessions', () => {
  beforeEach(() =>
    jest.useFakeTimers({ now: new Date('2026-12-26T10:00:00Z') }),
  );
  afterEach(() => jest.useRealTimers());

  const cutoff = new Date('2026-12-26T09:00:00Z');

  it('ends a portal session unused for an hour and its tokens', async () => {
    const { service, prisma } = makeService({ tenantId: 't1', userId: 'u1' });
    await expect(service.endIfIdle('s1')).resolves.toBe(true);
    // Only WEB: phones upload in the background and stay signed in.
    expect(prisma.session.findFirst.mock.calls[0][0].where).toEqual({
      id: 's1',
      platform: 'WEB',
      lastActivityAt: { lt: cutoff },
    });
    for (const write of [prisma.session.update, prisma.refreshToken.updateMany])
      expect(write).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ revokeReason: 'IDLE_TIMEOUT' }),
        }),
      );
  });

  it('leaves any other session alone', async () => {
    const { service, prisma } = makeService(null);
    await expect(service.endIfIdle('s1')).resolves.toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not list idle portal sessions as active', async () => {
    const { service, prisma } = makeService(null);
    await service.listForUser('t1', 'u1');
    expect(prisma.session.findMany.mock.calls[0][0].where).toMatchObject({
      tenantId: 't1',
      userId: 'u1',
      NOT: { platform: 'WEB', lastActivityAt: { lt: cutoff } },
    });
  });
});

describe('SessionService push addresses', () => {
  function forSession(platform: string, deviceId: string | null, others = 0) {
    const made = makeService(null);
    made.prisma.session.findFirst
      .mockReset()
      .mockResolvedValue({ id: 's1', platform, deviceId });
    made.prisma.session.count.mockResolvedValue(others);
    return made;
  }

  it('drops the address of the phone whose session ends', async () => {
    const { service, prisma } = forSession('MOBILE', 'phone-1');
    await service.revoke('t1', 'u1', 's1', 'ADMIN_REVOKED', 'admin');
    expect(prisma.session.count.mock.calls[0][0].where).toMatchObject({
      tenantId: 't1',
      userId: 'u1',
      deviceId: 'phone-1',
      id: { not: 's1' },
    });
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', deviceId: 'phone-1' },
    });
  });

  it('keeps it while the user has another login on that phone', async () => {
    const { service, prisma } = forSession('MOBILE', 'phone-1', 1);
    await service.revoke('t1', 'u1', 's1', 'LOGOUT');
    expect(prisma.deviceToken.deleteMany).not.toHaveBeenCalled();
  });

  it('keeps it when a portal session ends', async () => {
    const { service, prisma } = forSession('WEB', null);
    await service.revoke('t1', 'u1', 's1', 'LOGOUT');
    expect(prisma.deviceToken.deleteMany).not.toHaveBeenCalled();
  });

  it('drops every address on sign out everywhere', async () => {
    const { service, prisma } = makeService(null);
    await service.revokeAllForUser('t1', 'u1', 'ADMIN_FORCED_LOGOUT', 'admin');
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
    });
  });
});
