import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const matches = (given: string, expected: string): boolean =>
  timingSafeEqual(
    createHash('sha256').update(given).digest(),
    createHash('sha256').update(expected).digest(),
  );

/**
 * Basic auth for the Bull Board queue dashboard, which shows job payloads and
 * can retry or delete jobs. Without BULL_BOARD_USER/BULL_BOARD_PASS the
 * dashboard is hidden (404).
 *
 * Pass it to BullBoardModule.forRoot, never to app.use with a fixed path: the
 * board is mounted under the global prefix, so a guard on '/queues' left
 * '/api/queues' open.
 */
export function queueDashboardAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const user = process.env.BULL_BOARD_USER;
  const pass = process.env.BULL_BOARD_PASS;
  if (!user || !pass) {
    res.status(404).end();
    return;
  }
  const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
  if (scheme?.toLowerCase() === 'basic' && encoded) {
    const given = Buffer.from(encoded, 'base64').toString();
    if (matches(given, `${user}:${pass}`)) {
      next();
      return;
    }
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="queues"');
  res.status(401).end();
}

/**
 * Metrics are for the Prometheus container, which calls the API directly on
 * the Docker network. Anything from the internet arrives through Caddy, which
 * always sets X-Forwarded-For, and gets a 404.
 */
export function internalOnly(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.headers['x-forwarded-for'] !== undefined) {
    res.status(404).end();
    return;
  }
  next();
}
