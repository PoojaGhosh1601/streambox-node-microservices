import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedError } from '@streambox/common-exception';
import { assertAuthConfig, basicAuth, basicAuthHeader, matchesPath } from '../src';

const config = { enabled: true, username: 'user', password: 'secret', publicPaths: ['/actuator/health*', '/open'] };

function call(authorization: string | undefined, path: string, cfg = config) {
  const req = {
    path,
    principal: undefined as string | undefined,
    header: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
  };
  const res = { setHeader: vi.fn() };
  const next = vi.fn();
  basicAuth(cfg)(req as never, res as never, next);
  return { req, res, next };
}

describe('basicAuth', () => {
  it('accepts valid credentials and sets the principal', () => {
    const { req, next } = call(basicAuthHeader('user', 'secret'), '/api/v1/users');
    expect(next).toHaveBeenCalledWith();
    expect(req.principal).toBe('user');
  });

  it('rejects missing or wrong credentials with 401 and a challenge header', () => {
    for (const header of [undefined, basicAuthHeader('user', 'wrong'), 'Bearer abc']) {
      const { res, next } = call(header, '/api/v1/users');
      expect(next.mock.calls[0]?.[0]).toBeInstanceOf(UnauthorizedError);
      expect(res.setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Basic realm="streambox"');
    }
  });

  it('lets public paths through without credentials', () => {
    const { next } = call(undefined, '/actuator/health/liveness');
    expect(next).toHaveBeenCalledWith();
  });

  it('is a no-op when disabled', () => {
    const { next } = call(undefined, '/api/v1/users', { ...config, enabled: false });
    expect(next).toHaveBeenCalledWith();
  });

  it('requires credentials to be configured when enabled', () => {
    expect(() => assertAuthConfig({ enabled: true, username: '', password: 'x' })).toThrow('STREAMBOX_AUTH_USERNAME');
    expect(() => assertAuthConfig({ enabled: false, username: '', password: '' })).not.toThrow();
  });

  it('matches exact and prefix patterns', () => {
    expect(matchesPath('/open', ['/open'])).toBe(true);
    expect(matchesPath('/open/more', ['/open'])).toBe(false);
    expect(matchesPath('/swagger-ui/index.html', ['/swagger-ui*'])).toBe(true);
  });
});
