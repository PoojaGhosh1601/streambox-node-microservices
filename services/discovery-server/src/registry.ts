import type { ServiceInstance } from '@streambox/common-discovery';

export interface RegisteredInstance extends ServiceInstance {
  registeredAt: string;
  lastHeartbeat: string;
}

interface Lease {
  instance: ServiceInstance;
  registeredAt: number;
  lastHeartbeat: number;
}

/** In-memory service registry with heartbeat leases (what Eureka Server provides in the Spring stack). */
export class ServiceRegistry {
  private readonly leases = new Map<string, Map<string, Lease>>();

  constructor(
    private readonly leaseDurationMs: number = 30_000,
    private readonly clock: () => number = Date.now,
  ) {}

  register(instance: ServiceInstance): RegisteredInstance {
    const name = instance.name.toLowerCase();
    const now = this.clock();
    const group = this.leases.get(name) ?? new Map<string, Lease>();
    const previous = group.get(instance.instanceId);
    const lease: Lease = {
      instance: { ...instance, name },
      registeredAt: previous?.registeredAt ?? now,
      lastHeartbeat: now,
    };
    group.set(instance.instanceId, lease);
    this.leases.set(name, group);
    return this.toPublic(lease);
  }

  /** Returns false when the lease is unknown or expired - the client must register again. */
  renew(name: string, instanceId: string): boolean {
    const lease = this.leases.get(name.toLowerCase())?.get(instanceId);
    if (!lease || this.isExpired(lease)) return false;
    lease.lastHeartbeat = this.clock();
    return true;
  }

  cancel(name: string, instanceId: string): boolean {
    const group = this.leases.get(name.toLowerCase());
    const removed = group?.delete(instanceId) ?? false;
    if (group && group.size === 0) this.leases.delete(name.toLowerCase());
    return removed;
  }

  instances(name: string): RegisteredInstance[] {
    const group = this.leases.get(name.toLowerCase());
    if (!group) return [];
    return [...group.values()].filter((lease) => !this.isExpired(lease)).map((lease) => this.toPublic(lease));
  }

  applications(): Record<string, RegisteredInstance[]> {
    const result: Record<string, RegisteredInstance[]> = {};
    for (const name of [...this.leases.keys()].sort()) {
      const instances = this.instances(name);
      if (instances.length > 0) result[name] = instances;
    }
    return result;
  }

  /** Removes instances whose heartbeat is older than the lease; returns how many were evicted. */
  evictExpired(): number {
    let evicted = 0;
    for (const [name, group] of this.leases) {
      for (const [id, lease] of group) {
        if (this.isExpired(lease)) {
          group.delete(id);
          evicted += 1;
        }
      }
      if (group.size === 0) this.leases.delete(name);
    }
    return evicted;
  }

  private isExpired(lease: Lease): boolean {
    return this.clock() - lease.lastHeartbeat > this.leaseDurationMs;
  }

  private toPublic(lease: Lease): RegisteredInstance {
    return {
      ...lease.instance,
      registeredAt: new Date(lease.registeredAt).toISOString(),
      lastHeartbeat: new Date(lease.lastHeartbeat).toISOString(),
    };
  }
}
