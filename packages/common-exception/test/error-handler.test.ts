import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ConflictError, errorHandler, NotFoundError, type ErrorResponse } from '../src';

function run(error: unknown, sink?: Parameters<typeof errorHandler>[0]) {
  const handler = errorHandler(sink);
  const res = {
    headersSent: false,
    statusCode: 0,
    body: undefined as ErrorResponse | undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: ErrorResponse) {
      this.body = body;
      return this;
    },
  };
  const req = { requestId: 'req-1', method: 'POST', originalUrl: '/api/v1/users' };
  handler(error, req as never, res as never, vi.fn());
  return res;
}

describe('errorHandler', () => {
  it('maps StreamboxError subclasses to their status', () => {
    const notFound = run(new NotFoundError('User not found'));
    expect(notFound.statusCode).toBe(404);
    expect(notFound.body).toMatchObject({ status: 404, error: 'Not Found', message: 'User not found', requestId: 'req-1' });
    expect(run(new ConflictError('dup')).statusCode).toBe(409);
  });

  it('maps validation errors to 400 with readable field messages', () => {
    const result = z.object({ email: z.string({ required_error: 'is required' }) }).safeParse({});
    if (result.success) throw new Error('expected failure');
    const res = run(result.error);
    expect(res.statusCode).toBe(400);
    expect(res.body?.message).toBe('email is required');
  });

  it('maps malformed JSON bodies to 400', () => {
    const res = run(Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed', status: 400 }));
    expect(res.statusCode).toBe(400);
    expect(res.body?.message).toContain('Request body is invalid');
  });

  it('hides internals of unexpected errors and reports them to the error sink', async () => {
    const errorSink = vi.fn();
    const res = run(new Error('database password leaked'), { errorSink });
    expect(res.statusCode).toBe(500);
    expect(res.body?.message).toBe('Internal server error');
    await Promise.resolve();
    await Promise.resolve();
    expect(errorSink).toHaveBeenCalledTimes(1);
  });

  it('does not report client errors to the sink', async () => {
    const errorSink = vi.fn();
    run(new NotFoundError('nope'), { errorSink });
    await Promise.resolve();
    expect(errorSink).not.toHaveBeenCalled();
  });
});
