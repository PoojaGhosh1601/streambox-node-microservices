import { describe, expect, it } from 'vitest';
import { matchRoute } from '../src/routes';

describe('gateway routing table', () => {
  it('routes user and subscription paths to their services', () => {
    expect(matchRoute('/api/v1/users/123')?.service).toBe('user-service');
    expect(matchRoute('/api/v1/subscriptions')?.service).toBe('subscription');
    expect(matchRoute('/hello-world-internationalized')?.service).toBe('user-service');
  });

  it('prefers the longest prefix', () => {
    expect(matchRoute('/api/v1/user-resources/1')?.prefix).toBe('/api/v1/user-resources');
    expect(matchRoute('/api/versioned/users/v1/1')?.prefix).toBe('/api/versioned/users');
  });

  it('does not match partial segment names or unknown paths', () => {
    expect(matchRoute('/api/v1/usersX')).toBeUndefined();
    expect(matchRoute('/nothing')).toBeUndefined();
  });
});
