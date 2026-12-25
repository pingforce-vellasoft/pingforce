import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import pinoHttp from 'pino-http';

import { httpLoggingOptions } from './http-logging';

describe('httpLoggingOptions', () => {
  let server: Server;
  let lines: string[];

  async function send(status: number, user?: object) {
    lines = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const log = pinoHttp({ ...httpLoggingOptions }, stream);
    server = createServer((req, res) => {
      log(req, res);
      // The auth guard sets the user after the logger has seen the request.
      (req as IncomingMessage & { user?: object }).user = user;
      res.setHeader('set-cookie', 'session=cookie-out');
      res.statusCode = status;
      res.end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/employees`, {
      headers: { authorization: 'Bearer token-in', cookie: 'a=cookie-in' },
    });
    await new Promise((done) => server.close(done));
    expect(lines).toHaveLength(1);
    return { response, line: JSON.parse(lines[0]) };
  }

  it.each([200, 500])(
    'logs request id, tenant and user on a %i',
    async (status) => {
      const { response, line } = await send(status, {
        tenantId: 'tenant-1',
        userId: 'user-1',
      });

      expect(line.req.id).toBe(response.headers.get('x-request-id'));
      expect(line).toMatchObject({ tenant_id: 'tenant-1', user_id: 'user-1' });
    },
  );

  it.each([200, 500])('hides tokens and cookies on a %i', async (status) => {
    const { line } = await send(status);

    expect(line.req.headers.authorization).toBe('[Redacted]');
    expect(lines[0]).not.toMatch(/token-in|cookie-in|cookie-out/);
  });

  it('logs an anonymous request without tenant or user', async () => {
    const { line } = await send(200);

    expect(line).not.toHaveProperty('tenant_id');
    expect(line).not.toHaveProperty('user_id');
  });
});
