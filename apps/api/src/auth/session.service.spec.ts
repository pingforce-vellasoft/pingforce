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
    },
    refreshToken: { updateMany: jest.fn() },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const service = new SessionService(
    prisma as unknown as Deps[0],
    { log: jest.fn().mockResolvedValue(undefined) } as unknown as Deps[1],
    { markLogout: jest.fn() } as unknown as Deps[2],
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
