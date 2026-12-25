const READ_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

// Prisma: unreachable, timed out, connection closed, pool timeout.
// PostgreSQL: admin shutdown, crash shutdown, still starting up.
// Node: socket errors; EAI_AGAIN is Docker DNS while a container restarts.
const CONNECTION_CODES = new Set([
  'P1001',
  'P1008',
  'P1017',
  'P2024',
  '57P01',
  '57P02',
  '57P03',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
]);

// node-postgres raises these without a code.
const CONNECTION_MESSAGE =
  /Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error|Client was closed|terminating connection due to|database system is (starting up|shutting down)/i;

const DELAYS_MS = [100, 250, 500, 1000, 2000, 2000, 2000];
const GIVE_UP_AFTER_MS = 10_000;

export function isConnectionError(error: unknown, depth = 0): boolean {
  if (typeof error !== 'object' || error === null || depth > 4) return false;
  const { code, originalCode, message, cause, meta } = error as Record<
    string,
    unknown
  >;
  return (
    CONNECTION_CODES.has(String(code)) ||
    CONNECTION_CODES.has(String(originalCode)) ||
    (typeof message === 'string' && CONNECTION_MESSAGE.test(message)) ||
    isConnectionError(cause, depth + 1) ||
    isConnectionError(
      (meta as { driverAdapterError?: unknown } | undefined)
        ?.driverAdapterError,
      depth + 1,
    )
  );
}

/**
 * Repeats a read that failed because the database connection dropped, so a
 * short database restart does not reach the user. Writes are never repeated:
 * one may have been committed before the connection was lost.
 */
export async function retryRead<T>(
  operation: string,
  run: () => Promise<T>,
  wait: (ms: number) => Promise<unknown> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  if (!READ_OPERATIONS.has(operation)) return run();
  const startedAt = Date.now();
  for (const delay of DELAYS_MS) {
    try {
      return await run();
    } catch (error) {
      if (
        !isConnectionError(error) ||
        Date.now() - startedAt + delay > GIVE_UP_AFTER_MS
      ) {
        throw error;
      }
      await wait(delay);
    }
  }
  return run();
}
