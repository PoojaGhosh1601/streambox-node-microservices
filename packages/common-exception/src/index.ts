import { STATUS_CODES } from 'node:http';
import type { NextFunction, Response } from 'express';
import type { CorrelatedRequest } from '@streambox/common-correlation';
import { ZodError } from 'zod';
import { RequestLogger } from '@streambox/common-logging';

export class StreamboxError extends Error {
  constructor(
    readonly status: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
  }
}

export class BadRequestError extends StreamboxError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(400, message, options);
  }
}
export class UnauthorizedError extends StreamboxError {
  constructor(message = 'Authentication required') {
    super(401, message);
  }
}
export class NotFoundError extends StreamboxError {
  constructor(message: string) {
    super(404, message);
  }
}
export class NotAcceptableError extends StreamboxError {
  constructor(message: string) {
    super(406, message);
  }
}
export class ConflictError extends StreamboxError {
  constructor(message: string) {
    super(409, message);
  }
}
export class TooManyRequestsError extends StreamboxError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(429, message, options);
  }
}
export class BadGatewayError extends StreamboxError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(502, message, options);
  }
}
export class ServiceUnavailableError extends StreamboxError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(503, message, options);
  }
}

/** Standard error body returned by every service. */
export interface ErrorResponse {
  timestamp: string;
  status: number;
  error: string;
  message: string;
  path: string;
  requestId?: string;
}

/** Passed to the optional error sink (e.g. MongoDB error log in common-audit). */
export interface ErrorRecord extends ErrorResponse {
  method: string;
  stack?: string;
}
export type ErrorSink = (record: ErrorRecord) => void | Promise<void>;

export interface ErrorHandlerOptions {
  errorSink?: ErrorSink;
}

const logger = new RequestLogger('ExceptionHandler');

function classify(err: unknown): { status: number; message: string } {
  if (err instanceof ZodError) {
    const message = err.issues
      .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')} ${issue.message}` : issue.message))
      .filter((text, index, all) => all.indexOf(text) === index)
      .join('; ');
    return { status: 400, message: message || 'Request validation failed' };
  }
  if (err instanceof StreamboxError) {
    return { status: err.status, message: err.message };
  }
  const candidate = err as { type?: string; status?: number; statusCode?: number } | null;
  if (candidate?.type === 'entity.parse.failed') {
    return { status: 400, message: 'Request body is invalid or contains an unsupported value' };
  }
  if (candidate?.type === 'entity.too.large') {
    return { status: 413, message: 'Request body is too large' };
  }
  const status = candidate?.status ?? candidate?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return { status, message: (err as Error).message };
  }
  return { status: 500, message: 'Internal server error' };
}

export function notFoundHandler() {
  return (req: CorrelatedRequest, _res: Response, next: NextFunction): void => {
    next(new NotFoundError(`No handler found for ${req.method} ${req.path}`));
  };
}

/** Global error handler - must be registered after all routes. */
export function errorHandler(options: ErrorHandlerOptions = {}) {
  return (err: unknown, req: CorrelatedRequest, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const { status, message } = classify(err);
    const requestId = req.requestId ?? 'n/a';
    const body: ErrorResponse = {
      timestamp: new Date().toISOString(),
      status,
      error: STATUS_CODES[status] ?? 'Error',
      message,
      path: req.originalUrl,
      requestId: req.requestId,
    };

    if (status >= 500) {
      logger.error(requestId, `${req.method} ${req.originalUrl} failed with ${status}`, { err });
    } else {
      logger.warn(requestId, `${req.method} ${req.originalUrl} rejected with ${status}: ${message}`);
    }

    if (options.errorSink && status >= 500) {
      const record: ErrorRecord = { ...body, method: req.method, stack: err instanceof Error ? err.stack : undefined };
      Promise.resolve()
        .then(() => options.errorSink?.(record))
        .catch((sinkError: unknown) => logger.warn(requestId, 'Error sink failed', { err: sinkError }));
    }

    res.status(status).json(body);
  };
}
