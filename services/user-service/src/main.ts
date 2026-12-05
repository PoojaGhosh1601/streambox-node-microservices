import { AuditService, createMongoErrorSink, LogAuditSink, MongoAuditSink } from '@streambox/common-audit';
import { baseConfigSchema, envPort, loadEnvFiles, parseConfig } from '@streambox/common-config';
import { DiscoveryClient } from '@streambox/common-discovery';
import { RequestLogger } from '@streambox/common-logging';
import { connectMongo, disconnectMongo, MongoHealthIndicator, mongoConfigSchema } from '@streambox/common-mongodb';
import { initLogging, startService } from '@streambox/common-web';
import { buildApp, SERVICE } from './app';
import { MongoUserRepository } from './mongo-repository';

loadEnvFiles(process.cwd());
const config = parseConfig(baseConfigSchema.merge(mongoConfigSchema('user-service')).extend({ SERVER_PORT: envPort(8080) }));

initLogging(SERVICE.name, config.LOG_LEVEL, config.LOG_PRETTY);
const logger = new RequestLogger('UserServiceApplication', 'context');

async function main(): Promise<void> {
  await connectMongo(config);

  const app = buildApp({
    repository: new MongoUserRepository(),
    audit: new AuditService(SERVICE.name, [new LogAuditSink(), new MongoAuditSink()]),
    auth: {
      enabled: config.STREAMBOX_AUTH_ENABLED,
      username: config.STREAMBOX_AUTH_USERNAME,
      password: config.STREAMBOX_AUTH_PASSWORD,
    },
    indicators: [new MongoHealthIndicator()],
    errorSink: createMongoErrorSink(SERVICE.name),
  });

  const discovery = new DiscoveryClient({
    enabled: config.DISCOVERY_ENABLED,
    serverUrl: config.DISCOVERY_SERVER_URL,
    serviceName: SERVICE.name,
    host: config.SERVICE_HOST,
    port: config.SERVER_PORT,
  });

  await startService({ app, service: SERVICE, port: config.SERVER_PORT, discovery, onShutdown: disconnectMongo });
}

main().catch((error: unknown) => {
  logger.error('startup', 'User service failed to start', { err: error });
  process.exit(1);
});
