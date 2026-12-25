import { isConnectionError, retryRead } from './read-retry';

const noWait = () => Promise.resolve();
const failing = (error: unknown, times: number) => {
  const run = jest.fn().mockResolvedValue('row');
  for (let i = 0; i < times; i++) run.mockRejectedValueOnce(error);
  return run;
};

describe('retryRead', () => {
  it.each([
    ['Prisma code', { code: 'P1001' }],
    ['closed connection', { code: 'P1017' }],
    ['database starting up', { cause: { originalCode: '57P03' } }],
    ['Docker DNS', { code: 'EAI_AGAIN' }],
    ['dropped socket', new Error('Connection terminated unexpectedly')],
  ])('repeats a read after: %s', async (_name, error) => {
    const run = failing(error, 3);

    await expect(retryRead('findMany', run, noWait)).resolves.toBe('row');
    expect(run).toHaveBeenCalledTimes(4);
  });

  it.each(['create', 'update', 'updateMany', 'upsert', 'delete'])(
    'never repeats %s',
    async (operation) => {
      const run = failing({ code: 'P1017' }, 1);

      await expect(retryRead(operation, run, noWait)).rejects.toEqual({
        code: 'P1017',
      });
      expect(run).toHaveBeenCalledTimes(1);
    },
  );

  it('does not repeat a read that failed for another reason', async () => {
    const run = failing({ code: 'P2025' }, 1);

    await expect(retryRead('findFirst', run, noWait)).rejects.toEqual({
      code: 'P2025',
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gives up when the database stays away', async () => {
    const run = failing({ code: 'P1001' }, 100);

    await expect(retryRead('count', run, noWait)).rejects.toEqual({
      code: 'P1001',
    });
    expect(run.mock.calls.length).toBeLessThan(10);
  });

  it('survives an error that is its own cause', () => {
    const error: { cause?: unknown } = {};
    error.cause = error;

    expect(isConnectionError(error)).toBe(false);
  });
});
