import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { lookup } from 'node:dns/promises';
import { TenantEmailConfigService } from './tenant-email-config.service';

// No real DNS in unit tests: *.x.io is public, internal.x.io is private.
jest.mock('node:dns/promises', () => ({
  lookup: jest.fn(async (host: string) =>
    host === 'internal.x.io'
      ? [{ address: '10.0.0.7', family: 4 }]
      : [{ address: '93.184.216.34', family: 4 }],
  ),
}));

/**
 * Per-tenant email provider config (Email.md §5):
 * - SMTP passwords round-trip through AES-256-GCM under the platform key,
 * - storing a password without a key is refused (no plaintext fallback),
 * - transport resolution honours ACTIVE status and falls back to null,
 * - upsert invalidates the cached transport.
 */

type Ctor = ConstructorParameters<typeof TenantEmailConfigService>;

function makeService(opts: {
  key?: string;
  config?: Record<string, unknown> | null;
  allowedHosts?: string;
}) {
  const prisma = {
    tenantEmailConfig: {
      findUnique: jest.fn().mockResolvedValue(opts.config ?? null),
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({}),
    },
  };
  const config = {
    get: jest.fn((name: string) =>
      name === 'EMAIL_CONFIG_ENCRYPTION_KEY'
        ? opts.key
        : name === 'TENANT_SMTP_ALLOWED_HOSTS'
          ? opts.allowedHosts
          : undefined,
    ),
  };
  const service = new TenantEmailConfigService(
    prisma as unknown as Ctor[0],
    config as unknown as Ctor[1],
  );
  return { service, prisma };
}

const HEX_KEY = randomBytes(32).toString('hex');

describe('TenantEmailConfigService', () => {
  it('round-trips a password through AES-256-GCM', () => {
    const { service } = makeService({ key: HEX_KEY });
    const sealed = service.encrypt('smtp-secret');
    expect(sealed).not.toContain('smtp-secret');
    expect(sealed.split(':')).toHaveLength(3);
    expect(service.decrypt(sealed)).toBe('smtp-secret');
  });

  it('accepts a base64-encoded 32-byte key', () => {
    const { service } = makeService({
      key: randomBytes(32).toString('base64'),
    });
    expect(service.decrypt(service.encrypt('x'))).toBe('x');
  });

  it('refuses to store a password when no encryption key is configured', () => {
    const { service } = makeService({ key: undefined });
    expect(() => service.encrypt('secret')).toThrow(BadRequestException);
  });

  it('rejects upsert with password when key missing, allows passwordless', async () => {
    const { service, prisma } = makeService({ key: undefined });

    await expect(
      service.upsert('t1', {
        host: 'smtp.x.io',
        fromAddress: 'no-reply@x.io',
        password: 'secret',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.tenantEmailConfig.upsert).not.toHaveBeenCalled();

    prisma.tenantEmailConfig.findUnique.mockResolvedValue({
      host: 'smtp.x.io',
      port: 587,
      secure: false,
      username: null,
      passwordEnc: null,
      fromAddress: 'no-reply@x.io',
      status: 'ACTIVE',
      updatedAt: new Date(),
    });
    const masked = await service.upsert('t1', {
      host: 'smtp.x.io',
      fromAddress: 'no-reply@x.io',
    });
    expect(prisma.tenantEmailConfig.upsert).toHaveBeenCalled();
    expect(masked).toEqual(expect.objectContaining({ hasPassword: false }));
  });

  it('never returns the password from getMasked', async () => {
    const { service } = makeService({
      key: HEX_KEY,
      config: {
        host: 'smtp.x.io',
        port: 465,
        secure: true,
        username: 'mailer',
        passwordEnc: 'iv:tag:data',
        fromAddress: 'no-reply@x.io',
        status: 'ACTIVE',
        updatedAt: new Date(),
      },
    });
    const masked = (await service.getMasked('t1')) as Record<string, unknown>;
    expect(masked.hasPassword).toBe(true);
    expect(JSON.stringify(masked)).not.toContain('iv:tag:data');
  });

  it('returns null transport when tenant has no config (global fallback)', async () => {
    const { service } = makeService({ key: HEX_KEY, config: null });
    expect(await service.getTransport('t1')).toBeNull();
  });

  it('returns null transport for DISABLED configs', async () => {
    const { service } = makeService({
      key: HEX_KEY,
      config: {
        host: 'smtp.x.io',
        port: 587,
        secure: false,
        username: null,
        passwordEnc: null,
        fromAddress: 'no-reply@x.io',
        status: 'DISABLED',
      },
    });
    expect(await service.getTransport('t1')).toBeNull();
  });

  it('builds a transport for ACTIVE configs and caches it', async () => {
    const { service, prisma } = makeService({
      key: HEX_KEY,
      config: {
        host: 'smtp.x.io',
        port: 587,
        secure: false,
        username: null,
        passwordEnc: null,
        fromAddress: 'branded@tenant.io',
        status: 'ACTIVE',
      },
    });

    const first = await service.getTransport('t1');
    expect(first?.fromAddress).toBe('branded@tenant.io');

    await service.getTransport('t1');
    expect(prisma.tenantEmailConfig.findUnique).toHaveBeenCalledTimes(1);
  });

  it('invalidates the cache on upsert', async () => {
    const cfg = {
      host: 'smtp.x.io',
      port: 587,
      secure: false,
      username: null,
      passwordEnc: null,
      fromAddress: 'a@x.io',
      status: 'ACTIVE',
      updatedAt: new Date(),
    };
    const { service, prisma } = makeService({ key: HEX_KEY, config: cfg });

    await service.getTransport('t1');
    await service.upsert('t1', { host: 'smtp2.x.io', fromAddress: 'b@x.io' });
    await service.getTransport('t1');

    // 1 initial load + 1 getMasked inside upsert + 1 reload after invalidation
    expect(prisma.tenantEmailConfig.findUnique).toHaveBeenCalledTimes(3);
  });

  it('does not cache a lookup that began before the config was saved', async () => {
    const { service, prisma } = makeService({ key: HEX_KEY });
    let finishLookup: (row: null) => void = () => undefined;
    prisma.tenantEmailConfig.findUnique.mockReturnValueOnce(
      new Promise((resolve) => (finishLookup = resolve)),
    );
    const early = service.getTransport('t1');

    const saved = {
      host: 'smtp.x.io',
      port: 587,
      secure: false,
      username: null,
      passwordEnc: null,
      fromAddress: 'help@x.io',
      status: 'ACTIVE',
    };
    prisma.tenantEmailConfig.findUnique.mockResolvedValue(saved);
    await service.upsert(
      't1',
      { host: saved.host, fromAddress: saved.fromAddress },
      'admin',
    );
    finishLookup(null);
    await early;

    expect((await service.getTransport('t1'))?.fromAddress).toBe('help@x.io');
  });

  describe('SMTP host restriction', () => {
    it.each(['10.0.0.5', '127.0.0.1', '169.254.169.254', 'internal.x.io'])(
      'refuses to save %s',
      async (host) => {
        const { service, prisma } = makeService({ key: HEX_KEY });
        await expect(
          service.upsert('t1', { host, fromAddress: 'a@x.io' }),
        ).rejects.toThrow('public internet address');
        expect(prisma.tenantEmailConfig.upsert).not.toHaveBeenCalled();
      },
    );

    it('refuses a host that does not resolve', async () => {
      (lookup as jest.Mock).mockRejectedValueOnce(new Error('ENOTFOUND'));
      const { service } = makeService({ key: HEX_KEY });
      await expect(
        service.upsert('t1', { host: 'nope.x.io', fromAddress: 'a@x.io' }),
      ).rejects.toThrow('could not be resolved');
    });

    it('allows an exempted host such as the QA mailbox', async () => {
      const { service, prisma } = makeService({
        key: HEX_KEY,
        allowedHosts: 'mailpit, other',
      });
      await service.upsert('t1', { host: 'mailpit', fromAddress: 'a@x.io' });
      expect(prisma.tenantEmailConfig.upsert).toHaveBeenCalled();
    });

    it('falls back to global SMTP when a saved host now resolves privately', async () => {
      const { service } = makeService({
        key: HEX_KEY,
        config: {
          host: 'internal.x.io',
          port: 587,
          secure: false,
          username: null,
          passwordEnc: null,
          fromAddress: 'a@x.io',
          status: 'ACTIVE',
        },
      });
      expect(await service.getTransport('t1')).toBeNull();
    });
  });
});
