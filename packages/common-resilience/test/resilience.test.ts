import { describe, expect, it } from 'vitest';
import {
  Bulkhead,
  BulkheadFullError,
  CircuitBreaker,
  CircuitOpenError,
  RateLimiter,
  RateLimitExceededError,
  Retry,
  decorate,
} from '../src';

const fail = async (): Promise<never> => {
  throw new Error('boom');
};
const ok = async (): Promise<string> => 'ok';

describe('CircuitBreaker', () => {
  it('opens after the window fills with failures and rejects calls while open', async () => {
    let now = 0;
    const breaker = new CircuitBreaker({ slidingWindowSize: 4, waitDurationInOpenStateMs: 1000, clock: () => now });
    for (let i = 0; i < 4; i += 1) await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getState()).toBe('OPEN');
    await expect(breaker.execute(ok)).rejects.toBeInstanceOf(CircuitOpenError);
    now = 999;
    await expect(breaker.execute(ok)).rejects.toBeInstanceOf(CircuitOpenError);
  });

  it('half-opens after the wait and closes again after a successful probe', async () => {
    let now = 0;
    const breaker = new CircuitBreaker({ slidingWindowSize: 2, waitDurationInOpenStateMs: 1000, clock: () => now });
    await expect(breaker.execute(fail)).rejects.toThrow();
    await expect(breaker.execute(fail)).rejects.toThrow();
    expect(breaker.getState()).toBe('OPEN');
    now = 1000;
    await expect(breaker.execute(ok)).resolves.toBe('ok');
    expect(breaker.getState()).toBe('CLOSED');
  });

  it('re-opens when the probe fails', async () => {
    let now = 0;
    const breaker = new CircuitBreaker({ slidingWindowSize: 2, waitDurationInOpenStateMs: 1000, clock: () => now });
    await expect(breaker.execute(fail)).rejects.toThrow();
    await expect(breaker.execute(fail)).rejects.toThrow();
    now = 1000;
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getState()).toBe('OPEN');
  });

  it('does not count ignored errors', async () => {
    const breaker = new CircuitBreaker({ slidingWindowSize: 2, ignoreError: (e) => (e as Error).message === 'not-found' });
    const notFound = async (): Promise<never> => {
      throw new Error('not-found');
    };
    for (let i = 0; i < 10; i += 1) await expect(breaker.execute(notFound)).rejects.toThrow('not-found');
    expect(breaker.getState()).toBe('CLOSED');
  });

  it('stays closed while the failure rate is below the threshold', async () => {
    const breaker = new CircuitBreaker({ slidingWindowSize: 4, failureRateThreshold: 50 });
    await breaker.execute(ok);
    await breaker.execute(ok);
    await breaker.execute(ok);
    await expect(breaker.execute(fail)).rejects.toThrow();
    expect(breaker.getState()).toBe('CLOSED');
  });
});

describe('Retry', () => {
  it('retries until it succeeds', async () => {
    let calls = 0;
    const retry = new Retry({ maxAttempts: 3, sleep: async () => undefined });
    const result = await retry.execute(async () => {
      calls += 1;
      if (calls < 3) throw new Error('transient');
      return 'done';
    });
    expect(result).toBe('done');
    expect(calls).toBe(3);
  });

  it('gives up after max attempts', async () => {
    let calls = 0;
    const retry = new Retry({ maxAttempts: 3, sleep: async () => undefined });
    await expect(
      retry.execute(async () => {
        calls += 1;
        throw new Error('still failing');
      }),
    ).rejects.toThrow('still failing');
    expect(calls).toBe(3);
  });

  it('does not retry errors the predicate rejects', async () => {
    let calls = 0;
    const retry = new Retry({ maxAttempts: 3, retryOn: () => false, sleep: async () => undefined });
    await expect(
      retry.execute(async () => {
        calls += 1;
        throw new Error('permanent');
      }),
    ).rejects.toThrow('permanent');
    expect(calls).toBe(1);
  });
});

describe('RateLimiter', () => {
  it('admits the limit per period and refreshes afterwards', async () => {
    let now = 0;
    const limiter = new RateLimiter({ limitForPeriod: 2, limitRefreshPeriodMs: 1000, clock: () => now });
    await limiter.execute(ok);
    await limiter.execute(ok);
    await expect(limiter.execute(ok)).rejects.toBeInstanceOf(RateLimitExceededError);
    now = 1000;
    await expect(limiter.execute(ok)).resolves.toBe('ok');
  });
});

describe('Bulkhead', () => {
  it('rejects calls above the concurrency limit', async () => {
    const bulkhead = new Bulkhead({ maxConcurrentCalls: 1 });
    let release: () => void = () => undefined;
    const blocked = bulkhead.execute(() => new Promise<void>((resolve) => (release = resolve)));
    await expect(bulkhead.execute(ok)).rejects.toBeInstanceOf(BulkheadFullError);
    release();
    await blocked;
    expect(bulkhead.concurrentCalls).toBe(0);
    await expect(bulkhead.execute(ok)).resolves.toBe('ok');
  });
});

describe('decorate', () => {
  it('retries inside the circuit breaker (one recorded call per retried operation)', async () => {
    let calls = 0;
    const breaker = new CircuitBreaker({ slidingWindowSize: 2 });
    const retry = new Retry({ maxAttempts: 3, sleep: async () => undefined });
    const call = decorate({ circuitBreaker: breaker, retry }, async () => {
      calls += 1;
      if (calls < 3) throw new Error('transient');
      return 'recovered';
    });
    await expect(call()).resolves.toBe('recovered');
    expect(calls).toBe(3);
    expect(breaker.getState()).toBe('CLOSED');
  });
});
