import { z } from 'zod';
import { correlationHeaders } from '@streambox/common-correlation';
import {
  BadGatewayError,
  NotFoundError,
  ServiceUnavailableError,
  type StreamboxError,
} from '@streambox/common-exception';
import { RequestLogger } from '@streambox/common-logging';
import { decorate, isRejectedByPolicy, type ResiliencePolicies } from '@streambox/common-resilience';
import { basicAuthHeader } from '@streambox/common-security';
import type { UserDirectory, UserSummary } from './domain';

export class UserNotFoundError extends NotFoundError {
  constructor(userId: string) {
    super(`User not found: ${userId}`);
  }
}

/** The user service answered with a non-2xx status. */
export class UpstreamHttpError extends Error {
  constructor(readonly status: number) {
    super(`User Service responded with HTTP ${status}`);
    this.name = 'UpstreamHttpError';
  }
}
/** Connection refused, DNS failure, timeout... */
export class UpstreamUnavailableError extends Error {
  constructor(cause: unknown) {
    super('User Service is unreachable', { cause });
    this.name = 'UpstreamUnavailableError';
  }
}
export class UpstreamInvalidResponseError extends Error {
  constructor(cause?: unknown) {
    super('User Service returned an invalid response', cause === undefined ? undefined : { cause });
    this.name = 'UpstreamInvalidResponseError';
  }
}

/** Retry transient connection failures and 5xx responses; never retry 404. */
export const isRetryable = (error: unknown): boolean =>
  error instanceof UpstreamUnavailableError || (error instanceof UpstreamHttpError && error.status >= 500);

/** A 404 is a valid business answer: it must not count against the circuit breaker. */
export const isNotFound = (error: unknown): boolean => error instanceof UpstreamHttpError && error.status === 404;

const userResponseSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  active: z.boolean(),
});

export interface UserServiceClientOptions {
  /** e.g. http://user-service (logical name resolved by discovery) */
  baseUrl: string;
  timeoutMs: number;
  username: string;
  password: string;
  authEnabled: boolean;
  policies: ResiliencePolicies;
  /** Rewrites a logical base URL to a concrete instance (DiscoveryClient.resolveBaseUrl). */
  resolveBaseUrl?: (baseUrl: string) => Promise<string>;
  fetchImpl?: typeof fetch;
}

const SERVICE_UNAVAILABLE = 'User Service is temporarily unavailable';

/**
 * HTTP client for GET /api/v1/users/{id}. Calls are protected by bulkhead, rate limiter, circuit
 * breaker and retry. There is deliberately NO fabricated fallback user: when the user service cannot
 * be reached the caller gets 503, because a wrong identity is worse than no answer.
 */
export class UserServiceClient implements UserDirectory {
  private readonly logger = new RequestLogger('UserServiceClient');
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: UserServiceClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async getUser(userId: string, requestId: string): Promise<UserSummary> {
    const call = decorate(this.options.policies, () => this.fetchUser(userId, requestId));
    try {
      return await call();
    } catch (error) {
      throw this.translate(error, userId, requestId);
    }
  }

  private async fetchUser(userId: string, requestId: string): Promise<UserSummary> {
    const base = this.options.resolveBaseUrl ? await this.options.resolveBaseUrl(this.options.baseUrl) : this.options.baseUrl;
    const url = `${base.replace(/\/$/, '')}/api/v1/users/${encodeURIComponent(userId)}`;
    const headers: Record<string, string> = { Accept: 'application/json', ...correlationHeaders(requestId) };
    if (this.options.authEnabled) headers.Authorization = basicAuthHeader(this.options.username, this.options.password);

    let response: Response;
    try {
      response = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(this.options.timeoutMs) });
    } catch (cause) {
      throw new UpstreamUnavailableError(cause);
    }
    if (!response.ok) throw new UpstreamHttpError(response.status);

    try {
      return userResponseSchema.parse(await response.json());
    } catch (cause) {
      throw new UpstreamInvalidResponseError(cause);
    }
  }

  private translate(error: unknown, userId: string, requestId: string): StreamboxError | unknown {
    if (error instanceof UpstreamHttpError && error.status === 404) {
      this.logger.warn(requestId, 'User Service did not find the user', { userId });
      return new UserNotFoundError(userId);
    }
    if (isRejectedByPolicy(error)) {
      this.logger.warn(requestId, `User Service call rejected (${(error as Error).name}); returning 503`, { userId });
      return new ServiceUnavailableError(SERVICE_UNAVAILABLE, { cause: error });
    }
    if (error instanceof UpstreamUnavailableError) {
      this.logger.error(requestId, 'User Service is unavailable', { userId, err: error });
      return new ServiceUnavailableError(SERVICE_UNAVAILABLE, { cause: error });
    }
    if (error instanceof UpstreamHttpError || error instanceof UpstreamInvalidResponseError) {
      this.logger.error(requestId, 'User Service request failed', {
        userId,
        status: error instanceof UpstreamHttpError ? error.status : undefined,
        err: error,
      });
      return new BadGatewayError('User Service request failed', { cause: error });
    }
    return error;
  }
}
