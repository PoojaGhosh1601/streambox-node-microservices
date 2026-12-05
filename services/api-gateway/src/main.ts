import { z } from 'zod';
import { baseConfigSchema, envPort, loadEnvFiles, parseConfig } from '@streambox/common-config';
import { DiscoveryClient } from '@streambox/common-discovery';
import { RequestLogger } from '@streambox/common-logging';
import { initLogging, startService } from '@streambox/common-web';
import { buildApp, SERVICE } from './app';

loadEnvFiles(process.cwd());
const config = parseConfig(
  baseConfigSchema.extend({
    SERVER_PORT: envPort(9000),
    GATEWAY_UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
    GATEWAY_RATE_LIMIT_PER_SECOND: z.coerce.number().int().positive().default(200),
    // Used only when the registry has no instance for a service (e.g. discovery not started yet).
    GATEWAY_FALLBACK_TARGETS: z
      .string()
      .default('{"user-service":"http://localhost:8080","subscription":"http://localhost:8081"}')
      .transform((value) => z.record(z.string().url()).parse(JSON.parse(value))),
  }),
);

initLogging(SERVICE.name, config.LOG_LEVEL, config.LOG_PRETTY);
const logger = new RequestLogger('GatewayApplication', 'context');

const discovery = new DiscoveryClient({
  enabled: config.DISCOVERY_ENABLED,
  serverUrl: config.DISCOVERY_SERVER_URL,
  serviceName: SERVICE.name,
  host: config.SERVICE_HOST,
  port: config.SERVER_PORT,
});

startService({
  app: buildApp({
    discovery,
    fallbackTargets: config.GATEWAY_FALLBACK_TARGETS,
    upstreamTimeoutMs: config.GATEWAY_UPSTREAM_TIMEOUT_MS,
    rateLimitPerSecond: config.GATEWAY_RATE_LIMIT_PER_SECOND,
  }),
  service: SERVICE,
  port: config.SERVER_PORT,
  discovery,
}).catch((error: unknown) => {
  logger.error('startup', 'API gateway failed to start', { err: error });
  process.exit(1);
});
