/**
 * Dependency-free resilience building blocks modelled on Resilience4j:
 * CircuitBreaker, Retry, RateLimiter and Bulkhead, plus `decorate` to compose them in the same
 * order as the Java UserServiceClient: Bulkhead( RateLimiter( CircuitBreaker( Retry( call )))).
 */

export type Clock = () => number;

export class CircuitOpenError extends Error {
  constructor(name: string) {
    super(`Circuit breaker '${name}' is open`);
    this.name = 'CircuitOpenError';
  }
}
export class RateLimitExceededError extends Error {
  constructor(name: string) {
    super(`Rate limit '${name}' exceeded`);
    this.name = 'RateLimitExceededError';
  }
}
export class BulkheadFullError extends Error {
  constructor(name: string) {
    super(`Bulkhead '${name}' is full`);
    this.name = 'BulkheadFullError';
  }
}

/** True when the error was produced by one of the protections rather than by the protected call. */
export function isRejectedByPolicy(error: unknown): boolean {
  return (
    error instanceof CircuitOpenError || error instanceof RateLimitExceededError || error instanceof BulkheadFullError
  );
}

// ---------------------------------------------------------------- circuit breaker

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  name?: string;
  /** Percentage (0-100) of failed calls that opens the circuit. */
  failureRateThreshold?: number;
  /** Number of most recent calls considered (count based sliding window). */
  slidingWindowSize?: number;
  /** Calls needed before the failure rate is evaluated; defaults to the window size. */
  minimumNumberOfCalls?: number;
  waitDurationInOpenStateMs?: number;
  permittedCallsInHalfOpenState?: number;
  /** Errors that are neither success nor failure (e.g. HTTP 404). */
  ignoreError?: (error: unknown) => boolean;
  clock?: Clock;
}

export class CircuitBreaker {
  readonly name: string;
  private readonly failureRateThreshold: number;
  private readonly windowSize: number;
  private readonly minimumCalls: number;
  private readonly waitMs: number;
  private readonly permittedHalfOpen: number;
  private readonly ignoreError: (error: unknown) => boolean;
  private readonly clock: Clock;

  private state: CircuitState = 'CLOSED';
  private outcomes: boolean[] = []; // true = failure
  private openedAt = 0;
  private halfOpenPermits = 0;
  private halfOpenOutcomes: boolean[] = [];

  constructor(options: CircuitBreakerOptions = {}) {
    this.name = options.name ?? 'streambox';
    this.failureRateThreshold = options.failureRateThreshold ?? 50;
    this.windowSize = options.slidingWindowSize ?? 10;
    this.minimumCalls = options.minimumNumberOfCalls ?? this.windowSize;
    this.waitMs = options.waitDurationInOpenStateMs ?? 10_000;
    this.permittedHalfOpen = options.permittedCallsInHalfOpenState ?? 1;
    this.ignoreError = options.ignoreError ?? (() => false);
    this.clock = options.clock ?? Date.now;
  }

  getState(): CircuitState {
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.acquirePermission();
    let result: T;
    try {
      result = await fn();
    } catch (error) {
      if (this.ignoreError(error)) this.onIgnored();
      else this.onResult(true);
      throw error;
    }
    this.onResult(false);
    return result;
  }

  private acquirePermission(): void {
    if (this.state === 'OPEN') {
      if (this.clock() - this.openedAt < this.waitMs) throw new CircuitOpenError(this.name);
      this.state = 'HALF_OPEN';
      this.halfOpenPermits = this.permittedHalfOpen;
      this.halfOpenOutcomes = [];
    }
    if (this.state === 'HALF_OPEN') {
      if (this.halfOpenPermits <= 0) throw new CircuitOpenError(this.name);
      this.halfOpenPermits -= 1;
    }
  }

  private onIgnored(): void {
    if (this.state === 'HALF_OPEN') this.halfOpenPermits += 1;
  }

  private failureRate(outcomes: boolean[]): number {
    return (outcomes.filter(Boolean).length / outcomes.length) * 100;
  }

  private onResult(failure: boolean): void {
    if (this.state === 'HALF_OPEN') {
      this.halfOpenOutcomes.push(failure);
      if (this.halfOpenOutcomes.length >= this.permittedHalfOpen) {
        if (this.failureRate(this.halfOpenOutcomes) >= this.failureRateThreshold) this.open();
        else this.close();
      }
      return;
    }
    if (this.state !== 'CLOSED') return;
    this.outcomes.push(failure);
    if (this.outcomes.length > this.windowSize) this.outcomes.shift();
    if (this.outcomes.length >= this.minimumCalls && this.failureRate(this.outcomes) >= this.failureRateThreshold) {
      this.open();
    }
  }

  private open(): void {
    this.state = 'OPEN';
    this.openedAt = this.clock();
    this.outcomes = [];
  }

  private close(): void {
    this.state = 'CLOSED';
    this.outcomes = [];
  }
}

// ---------------------------------------------------------------- retry

export interface RetryOptions {
  maxAttempts?: number;
  waitDurationMs?: number;
  retryOn?: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
}

export class Retry {
  private readonly maxAttempts: number;
  private readonly waitDurationMs: number;
  private readonly retryOn: (error: unknown) => boolean;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: RetryOptions = {}) {
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
    this.waitDurationMs = options.waitDurationMs ?? 200;
    this.retryOn = options.retryOn ?? (() => true);
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await fn();
      } catch (error) {
        if (attempt >= this.maxAttempts || !this.retryOn(error)) throw error;
        await this.sleep(this.waitDurationMs);
      }
    }
  }
}

// ---------------------------------------------------------------- rate limiter

export interface RateLimiterOptions {
  name?: string;
  limitForPeriod?: number;
  limitRefreshPeriodMs?: number;
  clock?: Clock;
}

/** Fixed-window limiter. Calls above the limit fail immediately (timeout 0) instead of queueing. */
export class RateLimiter {
  readonly name: string;
  private readonly limit: number;
  private readonly periodMs: number;
  private readonly clock: Clock;
  private windowStart: number;
  private used = 0;

  constructor(options: RateLimiterOptions = {}) {
    this.name = options.name ?? 'streambox';
    this.limit = options.limitForPeriod ?? 50;
    this.periodMs = options.limitRefreshPeriodMs ?? 1000;
    this.clock = options.clock ?? Date.now;
    this.windowStart = this.clock();
  }

  tryAcquire(): boolean {
    const now = this.clock();
    if (now - this.windowStart >= this.periodMs) {
      this.windowStart = now;
      this.used = 0;
    }
    if (this.used >= this.limit) return false;
    this.used += 1;
    return true;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.tryAcquire()) throw new RateLimitExceededError(this.name);
    return fn();
  }
}

// ---------------------------------------------------------------- bulkhead

export interface BulkheadOptions {
  name?: string;
  maxConcurrentCalls?: number;
}

/** Caps concurrent calls; additional calls are rejected immediately. */
export class Bulkhead {
  readonly name: string;
  private readonly max: number;
  private active = 0;

  constructor(options: BulkheadOptions = {}) {
    this.name = options.name ?? 'streambox';
    this.max = options.maxConcurrentCalls ?? 20;
  }

  get concurrentCalls(): number {
    return this.active;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) throw new BulkheadFullError(this.name);
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
    }
  }
}

// ---------------------------------------------------------------- composition

export interface ResiliencePolicies {
  bulkhead?: Bulkhead;
  rateLimiter?: RateLimiter;
  circuitBreaker?: CircuitBreaker;
  retry?: Retry;
}

export function decorate<T>(policies: ResiliencePolicies, fn: () => Promise<T>): () => Promise<T> {
  let call = fn;
  const { retry, circuitBreaker, rateLimiter, bulkhead } = policies;
  if (retry) {
    const inner = call;
    call = () => retry.execute(inner);
  }
  if (circuitBreaker) {
    const inner = call;
    call = () => circuitBreaker.execute(inner);
  }
  if (rateLimiter) {
    const inner = call;
    call = () => rateLimiter.execute(inner);
  }
  if (bulkhead) {
    const inner = call;
    call = () => bulkhead.execute(inner);
  }
  return call;
}

// ---------------------------------------------------------------- configuration

export interface ResilienceOverrides {
  name?: string;
  ignoreError?: (error: unknown) => boolean;
  retryOn?: (error: unknown) => boolean;
  clock?: Clock;
  sleep?: (ms: number) => Promise<void>;
}

const num = (env: NodeJS.ProcessEnv, key: string, fallback: number): number => {
  const parsed = Number(env[`STREAMBOX_RESILIENCE_${key}`]);
  return env[`STREAMBOX_RESILIENCE_${key}`] !== undefined && Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Builds the shared default policies (the streambox.resilience.* properties of the Java library),
 * tunable through STREAMBOX_RESILIENCE_* environment variables. Services pass their own predicates.
 */
export function createResilience(
  overrides: ResilienceOverrides = {},
  env: NodeJS.ProcessEnv = process.env,
): Required<ResiliencePolicies> {
  const name = overrides.name ?? 'streambox';
  return {
    circuitBreaker: new CircuitBreaker({
      name,
      failureRateThreshold: num(env, 'CIRCUIT_BREAKER_FAILURE_RATE_THRESHOLD', 50),
      slidingWindowSize: num(env, 'CIRCUIT_BREAKER_SLIDING_WINDOW_SIZE', 10),
      waitDurationInOpenStateMs: num(env, 'CIRCUIT_BREAKER_WAIT_DURATION_IN_OPEN_STATE', 10_000),
      ignoreError: overrides.ignoreError,
      clock: overrides.clock,
    }),
    retry: new Retry({
      maxAttempts: num(env, 'RETRY_MAX_ATTEMPTS', 3),
      waitDurationMs: num(env, 'RETRY_WAIT_DURATION', 200),
      retryOn: overrides.retryOn,
      sleep: overrides.sleep,
    }),
    rateLimiter: new RateLimiter({
      name,
      limitForPeriod: num(env, 'RATE_LIMITER_LIMIT_FOR_PERIOD', 50),
      limitRefreshPeriodMs: num(env, 'RATE_LIMITER_LIMIT_REFRESH_PERIOD', 1000),
      clock: overrides.clock,
    }),
    bulkhead: new Bulkhead({ name, maxConcurrentCalls: num(env, 'BULKHEAD_MAX_CONCURRENT_CALLS', 20) }),
  };
}
