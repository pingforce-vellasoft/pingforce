import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { AuditInterceptor } from './audit.interceptor';

const WORKSPACE = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

async function run(
  request: Record<string, unknown>,
  result: unknown = {},
): Promise<jest.Mock> {
  const log = jest.fn().mockResolvedValue(undefined);
  const interceptor = new AuditInterceptor({ log } as never);
  jest.spyOn(interceptor['logger'], 'log').mockImplementation();
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({
        user: { userId: 'super', tenantId: 'SYSTEM' },
        headers: {},
        params: {},
        ...request,
      }),
    }),
  } as unknown as ExecutionContext;
  const next: CallHandler = { handle: () => of(result) };
  await lastValueFrom(interceptor.intercept(context, next));
  return log;
}

describe('AuditInterceptor for platform actions', () => {
  it('files a workspace change under that workspace', async () => {
    const log = await run({
      method: 'PATCH',
      originalUrl: `/api/v1/tenants/${WORKSPACE}`,
      params: { id: WORKSPACE },
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: WORKSPACE, actorId: 'super' }),
    );
  });

  it('files a new workspace under the one just created', async () => {
    const log = await run(
      { method: 'POST', originalUrl: '/api/v1/tenants' },
      { id: WORKSPACE },
    );
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: WORKSPACE }),
    );
  });

  it('uses the workspace picked in the switcher', async () => {
    const log = await run({
      method: 'POST',
      originalUrl: '/api/v1/rbac/roles',
      headers: { 'x-tenant-id': OTHER },
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: OTHER }),
    );
  });

  it('never files platform settings under a workspace', async () => {
    const log = await run({
      method: 'PUT',
      originalUrl: '/api/v1/platform/settings',
      headers: { 'x-tenant-id': OTHER },
      body: [{ key: 'MAPBOX_KEY', value: 'key' }],
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('leaves module access to its own entry', async () => {
    const log = await run({
      method: 'PATCH',
      originalUrl: `/api/v1/portal-access/${WORKSPACE}`,
      params: { tenantId: WORKSPACE },
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('ignores a switcher header from a workspace user', async () => {
    const log = await run({
      method: 'POST',
      originalUrl: '/api/v1/customers',
      user: { userId: 'u', tenantId: WORKSPACE },
      headers: { 'x-tenant-id': OTHER },
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: WORKSPACE }),
    );
  });
});
