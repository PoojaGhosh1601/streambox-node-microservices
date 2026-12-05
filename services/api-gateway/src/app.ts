import type { Express } from 'express';
import type {} from '@streambox/common-correlation';
import type { HealthIndicator } from '@streambox/common-actuator';
import type { DiscoveryClient } from '@streambox/common-discovery';
import {
  BadGatewayError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '@streambox/common-exception';
import { RequestLogger } from '@streambox/common-logging';
import { CircuitBreaker, CircuitOpenError, RateLimiter } from '@streambox/common-resilience';
import type { AuthConfig } from '@streambox/common-security';
import { createServiceApp, type ServiceMetadata } from '@streambox/common-web';
import { forward, GatewayUpstreamError, type ProxyTarget } from './proxy';
import { DEFAULT_ROUTES, matchRoute, type GatewayRoute } from './routes';

export const SERVICE: ServiceMetadata = {
  name: 'api-gateway',
  version: '1.0.0',
  description: 'Single entry point that routes requests to the StreamBox microservices.',
};

export interface GatewayDependencies {
  discovery: Pick<DiscoveryClient, 'resolve' | 'instances'>;
  /** Static fallback targets used when discovery has no instance for a service. */
  fallbackTargets?: Record<string, string>;
  routes?: GatewayRoute[];
  upstreamTimeoutMs?: number;
  /** Requests per second admitted by this gateway instance. */
  rateLimitPerSecond?: number;
  auth?: AuthConfig;
}

const logger = new RequestLogger('Gateway');

export function buildApp(deps: GatewayDependencies): Express {
  const routes = deps.routes ?? DEFAULT_ROUTES;
  const timeoutMs = deps.upstreamTimeoutMs ?? 10_000;
  const limiter = new RateLimiter({ name: 'gateway', limitForPeriod: deps.rateLimitPerSecond ?? 200, limitRefreshPeriodMs: 1000 });
  const breakers = new Map<string, CircuitBreaker>();
  const breakerFor = (service: string): CircuitBreaker => {
    let breaker = breakers.get(service);
    if (!breaker) {
      breaker = new CircuitBreaker({ name: service, slidingWindowSize: 10, waitDurationInOpenStateMs: 10_000 });
      breakers.set(service, breaker);
    }
    return breaker;
  };

  async function resolveTarget(service: string): Promise<ProxyTarget | undefined> {
    const instance = await deps.discovery.resolve(service);
    if (instance) return { protocol: instance.scheme, host: instance.host, port: instance.port };
    const fallback = deps.fallbackTargets?.[service];
    if (!fallback) return undefined;
    const url = new URL(fallback);
    return {
      protocol: url.protocol === 'https:' ? 'https' : 'http',
      host: url.hostname,
      port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80),
    };
  }

  const routedServices = [...new Set(routes.map((route) => route.service))];
  const discoveryIndicator: HealthIndicator = {
    name: 'discovery',
    async check() {
      const counts: Record<string, number> = {};
      for (const service of routedServices) counts[service] = (await deps.discovery.instances(service)).length;
      return { status: 'UP', details: { registeredInstances: counts } };
    },
  };

  return createServiceApp({
    service: SERVICE,
    // Authentication is enforced by the downstream services; the gateway forwards the Authorization header.
    auth: deps.auth ?? { enabled: false, username: '', password: '' },
    indicators: [discoveryIndicator],
    jsonBody: false,
    routes: (app) => {
      app.get('/gateway/routes', (_req, res) => {
        res.json(routes);
      });

      app.use(async (req, res, next) => {
        const route = matchRoute(req.path, routes);
        if (!route) {
          next();
          return;
        }
        if (!limiter.tryAcquire()) {
          res.setHeader('Retry-After', '1');
          throw new TooManyRequestsError('Too many requests, please retry shortly');
        }
        const target = await resolveTarget(route.service);
        if (!target) {
          logger.warn(req.requestId, 'No instance available', { service: route.service });
          throw new ServiceUnavailableError(`No instance of '${route.service}' is available`);
        }
        logger.debug(req.requestId, 'Routing request', { service: route.service, target: `${target.host}:${target.port}` });
        try {
          await breakerFor(route.service).execute(() => forward(req, res, target, timeoutMs));
        } catch (error) {
          if (error instanceof CircuitOpenError) {
            throw new ServiceUnavailableError(`'${route.service}' is temporarily unavailable`, { cause: error });
          }
          if (error instanceof GatewayUpstreamError) {
            logger.error(req.requestId, 'Upstream call failed', { service: route.service, err: error });
            throw new BadGatewayError(`'${route.service}' did not respond`, { cause: error });
          }
          next(error);
        }
      });
    },
  });
}
