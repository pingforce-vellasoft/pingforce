import { settlesWithin } from './settles-within';

describe('settlesWithin', () => {
  it('is true when the work finishes in time', async () => {
    await expect(settlesWithin(Promise.resolve('x'), 50)).resolves.toBe(true);
  });

  it('is false when the work is still pending', async () => {
    await expect(settlesWithin(new Promise(() => undefined), 10)).resolves.toBe(
      false,
    );
  });

  it('passes on a failure', async () => {
    await expect(
      settlesWithin(Promise.reject(new Error('down')), 50),
    ).rejects.toThrow('down');
  });
});
