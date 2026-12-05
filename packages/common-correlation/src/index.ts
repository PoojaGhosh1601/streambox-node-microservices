import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';
export const CORRELATION_ID_HEADER = 'X-Correlation-Id';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

export type CorrelatedRequest = Request;

const SAFE_ID = /^[\w.:-]{1,128}$/;

/**
 * Reads X-Request-Id (or X-Correlation-Id), generates one when absent and echoes it on the
 * response so every log line and downstream call of a request can be tied together.
 */
export function correlationMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = (req.header(REQUEST_ID_HEADER) ?? req.header(CORRELATION_ID_HEADER) ?? '').trim();
    const requestId = SAFE_ID.test(incoming) ? incoming : randomUUID();
    req.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    res.setHeader(CORRELATION_ID_HEADER, requestId);
    next();
  };
}

/** Headers to add to outbound service-to-service calls. */
export function correlationHeaders(requestId: string): Record<string, string> {
  return { [REQUEST_ID_HEADER]: requestId };
}
