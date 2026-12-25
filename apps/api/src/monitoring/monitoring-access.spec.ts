import type { AddressInfo } from 'node:net';
import { BullBoardModule } from '@bull-board/nestjs';
import { ExpressAdapter } from '@bull-board/express';
import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrometheusModule } from '@willsoto/nestjs-prometheus';
import { internalOnly, queueDashboardAuth } from './monitoring-access';

const basic = (value: string) => ({
  authorization: `Basic ${Buffer.from(value).toString('base64')}`,
});

// Mounted as main.ts mounts them (global prefix + URI versioning), because the
// original hole was a guard on a path the dashboard was not served from.
describe('monitoring access', () => {
  const saved = { ...process.env };
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        PrometheusModule.register({ defaultMetrics: { enabled: false } }),
        BullBoardModule.forRoot({
          route: '/queues',
          adapter: ExpressAdapter,
          middleware: queueDashboardAuth,
        }),
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use('/api/v1/metrics', internalOnly);
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  beforeEach(() => {
    process.env.BULL_BOARD_USER = 'ops';
    process.env.BULL_BOARD_PASS = 'pa:ss';
  });

  afterAll(async () => {
    process.env = saved;
    await app.close();
  });

  const status = async (path: string, headers: Record<string, string> = {}) =>
    (await fetch(base + path, { headers })).status;

  it.each([
    '/api/queues',
    '/api/queues/',
    '/API/Queues',
    '/api/queues/api/queues',
  ])('asks for a login on %s', async (path) => {
    expect(await status(path)).toBe(401);
    expect(await status(path, basic('ops:wrong'))).toBe(401);
  });

  it('refuses job actions without a login', async () => {
    const response = await fetch(
      `${base}/api/queues/api/queues/payroll/clean/failed`,
      { method: 'PUT' },
    );
    expect(response.status).toBe(401);
  });

  it('opens with the right login, including a colon in the password', async () => {
    expect(await status('/api/queues', basic('ops:pa:ss'))).toBe(200);
    expect(await status('/api/queues/api/queues', basic('ops:pa:ss'))).toBe(
      200,
    );
  });

  it('is hidden when no login is configured', async () => {
    delete process.env.BULL_BOARD_PASS;
    expect(await status('/api/queues', basic('ops:'))).toBe(404);
  });

  it('serves metrics inside the network only', async () => {
    expect(await status('/api/v1/metrics')).toBe(200);
    for (const path of [
      '/api/v1/metrics',
      '/api/v1/metrics/',
      '/API/v1/METRICS',
    ])
      expect(await status(path, { 'x-forwarded-for': '203.0.113.9' })).toBe(
        404,
      );
  });
});
