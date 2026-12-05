import { z } from 'zod';
import { AuditService, createMongoErrorSink, LogAuditSink, MongoAuditSink } from '@streambox/common-audit';
import { baseConfigSchema, envPort, loadEnvFiles, parseConfig } from '@streambox/common-config';
import { DiscoveryClient } from '@streambox/common-discovery';
import { RequestLogger } from '@streambox/common-logging';
import { connectMongo, disconnectMongo, MongoHealthIndicator, mongoConfigSchema } from '@streambox/common-mongodb';
import { createResilience } from '@streambox/common-resilience';
import { assertAuthConfig } from '@streambox/common-security';
import { initLogging, startService } from '@streambox/common-web';
import { buildApp, SERVICE } from './app';
import { MongoSubscriptionRepository } from './mongo-repository';
import { isNotFound, isRetryable, UserServiceClient } from './user-client';

loadEnvFiles(process.cwd());
const config = parseConfig(
  baseConfigSchema.merge(mongoConfigSchema('subscription')).extend({
    SERVER_PORT: envPort(8081),
    USER_SERVICE_URL: z.string().url().default('http://user-service'),
    USER_SERVICE_TIMEOUT: z.coerce.number().int().positive().default(3000),
  }),
);

initLogging(SERVICE.name, config.LOG_LEVEL, config.LOG_PRETTY);
const logger = new RequestLogger('SubscriptionApplication', 'context');

async function main(): Promise<void> {
  const auth = {
    enabled: config.STREAMBOX_AUTH_ENABLED,
    username: config.STREAMBOX_AUTH_USERNAME,
    password: config.STREAMBOX_AUTH_PASSWORD,
  };
  assertAuthConfig(auth);
  await connectMongo(config);

  const discovery = new DiscoveryClient({
    enabled: config.DISCOVERY_ENABLED,
    serverUrl: config.DISCOVERY_SERVER_URL,
    serviceName: SERVICE.name,
    host: config.SERVICE_HOST,
    port: config.SERVER_PORT,
  });

  const users = new UserServiceClient({
    baseUrl: config.USER_SERVICE_URL,
    timeoutMs: config.USER_SERVICE_TIMEOUT,
    username: auth.username,
    password: auth.password,
    authEnabled: auth.enabled,
    resolveBaseUrl: (url) => discovery.resolveBaseUrl(url),
    policies: createResilience({ name: 'user-service', ignoreError: isNotFound, retryOn: isRetryable }),
  });

  const app = buildApp({
    repository: new MongoSubscriptionRepository(),
    users,
    audit: new AuditService(SERVICE.name, [new LogAuditSink(), new MongoAuditSink()]),
    auth,
    indicators: [new MongoHealthIndicator()],
    errorSink: createMongoErrorSink(SERVICE.name),
  });

  await startService({ app, service: SERVICE, port: config.SERVER_PORT, discovery, onShutdown: disconnectMongo });
}

main().catch((error: unknown) => {
  logger.error('startup', 'Subscription service failed to start', { err: error });
  process.exit(1);
});
