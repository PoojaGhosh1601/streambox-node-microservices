import { z } from 'zod';
import { baseConfigSchema, envPort, loadEnvFiles, parseConfig } from '@streambox/common-config';
import { RequestLogger } from '@streambox/common-logging';
import { initLogging, startService } from '@streambox/common-web';
import { buildApp, SERVICE } from './app';
import { ServiceRegistry } from './registry';

loadEnvFiles(process.cwd());
const config = parseConfig(
  baseConfigSchema.extend({
    SERVER_PORT: envPort(8761),
    DISCOVERY_LEASE_DURATION_MS: z.coerce.number().int().positive().default(30_000),
    DISCOVERY_EVICTION_INTERVAL_MS: z.coerce.number().int().positive().default(10_000),
  }),
);

initLogging(SERVICE.name, config.LOG_LEVEL, config.LOG_PRETTY);
const logger = new RequestLogger('DiscoveryServer', 'context');

const registry = new ServiceRegistry(config.DISCOVERY_LEASE_DURATION_MS);
const eviction = setInterval(() => {
  const evicted = registry.evictExpired();
  if (evicted > 0) logger.warn('eviction', `Evicted ${evicted} instance(s) with expired leases`);
}, config.DISCOVERY_EVICTION_INTERVAL_MS);
eviction.unref();

startService({
  app: buildApp(registry),
  service: SERVICE,
  port: config.SERVER_PORT,
}).catch((error: unknown) => {
  logger.error('startup', 'Failed to start discovery server', { err: error });
  process.exit(1);
});
