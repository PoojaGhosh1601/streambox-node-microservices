import { RequestLogger } from '@streambox/common-logging';

export interface ServiceInstance {
  name: string;
  instanceId: string;
  host: string;
  port: number;
  scheme: 'http' | 'https';
  metadata?: Record<string, string>;
}

export interface DiscoveryClientOptions {
  enabled: boolean;
  serverUrl: string;
  serviceName: string;
  host: string;
  port: number;
  scheme?: 'http' | 'https';
  instanceId?: string;
  heartbeatIntervalMs?: number;
  cacheTtlMs?: number;
  fetchImpl?: typeof fetch;
}

const logger = new RequestLogger('DiscoveryClient', 'context');
const CONTEXT = 'discovery';

const normalize = (name: string): string => name.toLowerCase();
const isIpAddress = (host: string): boolean => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');

/**
 * Eureka-client equivalent: registers this service with the discovery server, keeps the lease alive
 * with heartbeats and resolves logical service names to instances with round-robin balancing.
 */
export class DiscoveryClient {
  private readonly fetchImpl: typeof fetch;
  private readonly instance: ServiceInstance;
  private readonly cache = new Map<string, { expiresAt: number; instances: ServiceInstance[] }>();
  private readonly counters = new Map<string, number>();
  private timer?: NodeJS.Timeout;
  private registered = false;

  constructor(private readonly options: DiscoveryClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.instance = {
      name: normalize(options.serviceName),
      instanceId: options.instanceId ?? `${options.host}:${options.serviceName}:${options.port}`,
      host: options.host,
      port: options.port,
      scheme: options.scheme ?? 'http',
    };
  }

  get enabled(): boolean {
    return this.options.enabled;
  }

  private url(path: string): string {
    return `${this.options.serverUrl.replace(/\/$/, '')}/registry${path}`;
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    return this.fetchImpl(this.url(path), {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(3000),
    });
  }

  /** Registers and starts heartbeats. Never throws: the service keeps running if discovery is down. */
  async start(): Promise<void> {
    if (!this.options.enabled) {
      logger.info(CONTEXT, 'Service discovery is disabled');
      return;
    }
    await this.register();
    this.timer = setInterval(() => void this.heartbeat(), this.options.heartbeatIntervalMs ?? 10_000);
    this.timer.unref();
  }

  async register(): Promise<void> {
    try {
      const response = await this.call('POST', '/apps', this.instance);
      this.registered = response.ok;
      if (response.ok) logger.info(CONTEXT, 'Registered with discovery server', { instanceId: this.instance.instanceId });
      else logger.warn(CONTEXT, 'Discovery server rejected registration', { status: response.status });
    } catch (error) {
      this.registered = false;
      logger.warn(CONTEXT, 'Discovery server unreachable; will retry on next heartbeat', {
        serverUrl: this.options.serverUrl,
        err: error,
      });
    }
  }

  private async heartbeat(): Promise<void> {
    if (!this.registered) {
      await this.register();
      return;
    }
    try {
      const response = await this.call(
        'PUT',
        `/apps/${encodeURIComponent(this.instance.name)}/${encodeURIComponent(this.instance.instanceId)}/heartbeat`,
      );
      if (response.status === 404) await this.register();
    } catch {
      this.registered = false;
    }
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    if (!this.options.enabled || !this.registered) return;
    try {
      await this.call(
        'DELETE',
        `/apps/${encodeURIComponent(this.instance.name)}/${encodeURIComponent(this.instance.instanceId)}`,
      );
      logger.info(CONTEXT, 'Deregistered from discovery server');
    } catch {
      // best effort
    }
  }

  async instances(serviceName: string): Promise<ServiceInstance[]> {
    const name = normalize(serviceName);
    const cached = this.cache.get(name);
    if (cached && cached.expiresAt > Date.now()) return cached.instances;
    try {
      const response = await this.call('GET', `/apps/${encodeURIComponent(name)}`);
      if (!response.ok) return cached?.instances ?? [];
      const instances = (await response.json()) as ServiceInstance[];
      this.cache.set(name, { expiresAt: Date.now() + (this.options.cacheTtlMs ?? 15_000), instances });
      return instances;
    } catch {
      return cached?.instances ?? [];
    }
  }

  /** Round-robin choice among the registered instances of a service. */
  async resolve(serviceName: string): Promise<ServiceInstance | undefined> {
    if (!this.options.enabled) return undefined;
    const list = await this.instances(serviceName);
    if (list.length === 0) return undefined;
    const name = normalize(serviceName);
    const next = this.counters.get(name) ?? 0;
    this.counters.set(name, next + 1);
    return list[next % list.length];
  }

  /**
   * Spring Cloud LoadBalancer behaviour: a URL such as `http://user-service` whose host is a
   * registered service name is rewritten to a concrete instance; anything else is returned as is.
   */
  async resolveBaseUrl(baseUrl: string): Promise<string> {
    if (!this.options.enabled) return baseUrl;
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      return baseUrl;
    }
    if (parsed.port !== '' || parsed.hostname === 'localhost' || isIpAddress(parsed.hostname)) return baseUrl;
    const instance = await this.resolve(parsed.hostname);
    if (!instance) return baseUrl;
    return `${instance.scheme}://${instance.host}:${instance.port}${parsed.pathname.replace(/\/$/, '')}`;
  }
}
