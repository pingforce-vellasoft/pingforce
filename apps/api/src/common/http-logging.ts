import type { IncomingMessage } from 'node:http';
import type { Options } from 'pino-http';

import { resolveRequestId } from './request-id';

type SignedInRequest = IncomingMessage & {
  user?: { tenantId?: string; userId?: string };
};

export const httpLoggingOptions: Options = {
  // Same id as the x-request-id header and error bodies (request-id.ts).
  genReqId: (req, res) => resolveRequestId(req, res),
  // pino-http calls this again when the response ends, after the auth guard
  // has set req.user.
  customProps: (req) => {
    const user = (req as SignedInRequest).user;
    return user ? { tenant_id: user.tenantId, user_id: user.userId } : {};
  },
  redact: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
  ],
};
