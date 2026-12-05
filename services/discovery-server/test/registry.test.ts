import { describe, expect, it } from 'vitest';
import { ServiceRegistry } from '../src/registry';

const instance = (name: string, id: string, port: number) => ({
  name,
  instanceId: id,
  host: 'localhost',
  port,
  scheme: 'http' as const,
});

describe('ServiceRegistry', () => {
  it('registers and lists instances case-insensitively', () => {
    const registry = new ServiceRegistry(30_000, () => 0);
    registry.register(instance('User-Service', 'a', 8080));
    registry.register(instance('user-service', 'b', 8082));
    expect(registry.instances('USER-SERVICE')).toHaveLength(2);
    expect(Object.keys(registry.applications())).toEqual(['user-service']);
  });

  it('renews leases and reports unknown instances', () => {
    let now = 0;
    const registry = new ServiceRegistry(1000, () => now);
    registry.register(instance('user-service', 'a', 8080));
    now = 900;
    expect(registry.renew('user-service', 'a')).toBe(true);
    now = 1800;
    expect(registry.instances('user-service')).toHaveLength(1);
    expect(registry.renew('user-service', 'missing')).toBe(false);
  });

  it('hides and evicts instances whose lease expired', () => {
    let now = 0;
    const registry = new ServiceRegistry(1000, () => now);
    registry.register(instance('user-service', 'a', 8080));
    now = 1001;
    expect(registry.instances('user-service')).toHaveLength(0);
    expect(registry.renew('user-service', 'a')).toBe(false);
    expect(registry.evictExpired()).toBe(1);
  });

  it('cancels registrations', () => {
    const registry = new ServiceRegistry();
    registry.register(instance('user-service', 'a', 8080));
    expect(registry.cancel('user-service', 'a')).toBe(true);
    expect(registry.cancel('user-service', 'a')).toBe(false);
    expect(registry.applications()).toEqual({});
  });
});
