import { BadGatewayError, ServiceUnavailableError } from '@streambox/common-exception';
import { createResilience } from '@streambox/common-resilience';
import { describe, expect, it, vi } from 'vitest';
import { isNotFound, isRetryable, UserNotFoundError, UserServiceClient } from '../src/user-client';

const user = { userId: 'u1', name: 'Ada', email: 'ada@example.com', active: true };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function createClient(fetchImpl: ReturnType<typeof vi.fn>, env: NodeJS.ProcessEnv = {}) {
  return new UserServiceClient({
    baseUrl: 'http://user-service',
    timeoutMs: 100,
    username: 'user',
    password: 'password',
    authEnabled: true,
    policies: createResilience(
      { name: 'test', ignoreError: isNotFound, retryOn: isRetryable, sleep: async () => undefined },
      env,
    ),
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

describe('UserServiceClient', () => {
  it('fetches the user with basic auth and correlation headers', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json(user));
    await expect(createClient(fetchMock).getUser('u 1', 'req-9')).resolves.toEqual(user);
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(url).toBe('http://user-service/api/v1/users/u%201');
    expect(init.headers.Authorization).toMatch(/^Basic /);
    expect(init.headers['X-Request-Id']).toBe('req-9');
  });

  it('maps 404 to UserNotFoundError without retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ message: 'nope' }, 404));
    await expect(createClient(fetchMock).getUser('u1', 'r')).rejects.toBeInstanceOf(UserNotFoundError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries 5xx responses three times then answers 502', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({}, 500));
    await expect(createClient(fetchMock).getUser('u1', 'r')).rejects.toBeInstanceOf(BadGatewayError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('recovers when a retry succeeds', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json(user));
    await expect(createClient(fetchMock).getUser('u1', 'r')).resolves.toEqual(user);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers 503 when the user service is unreachable (no fabricated user)', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(createClient(fetchMock).getUser('u1', 'r')).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('answers 502 for a malformed response body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ unexpected: true }));
    await expect(createClient(fetchMock).getUser('u1', 'r')).rejects.toBeInstanceOf(BadGatewayError);
  });

  it('opens the circuit after repeated failures and stops calling the user service', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const client = createClient(fetchMock, { STREAMBOX_RESILIENCE_RATE_LIMITER_LIMIT_FOR_PERIOD: '1000' });
    for (let i = 0; i < 10; i += 1) await expect(client.getUser('u1', 'r')).rejects.toBeInstanceOf(ServiceUnavailableError);
    const callsBefore = fetchMock.mock.calls.length;
    await expect(client.getUser('u1', 'r')).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it('does not count 404 answers against the circuit', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({}, 404));
    const client = createClient(fetchMock, { STREAMBOX_RESILIENCE_RATE_LIMITER_LIMIT_FOR_PERIOD: '1000' });
    for (let i = 0; i < 15; i += 1) await expect(client.getUser('u1', 'r')).rejects.toBeInstanceOf(UserNotFoundError);
    expect(fetchMock).toHaveBeenCalledTimes(15);
  });

  it('rejects with 503 when the rate limit is exceeded', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json(user));
    const client = createClient(fetchMock, { STREAMBOX_RESILIENCE_RATE_LIMITER_LIMIT_FOR_PERIOD: '2' });
    await client.getUser('u1', 'r');
    await client.getUser('u1', 'r');
    await expect(client.getUser('u1', 'r')).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
