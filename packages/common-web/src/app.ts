import express, { type Express } from 'express';
import type { Server } from 'node:http';
import { actuatorRouter, MetricsRegistry, metricsMiddleware, type HealthIndicator } from '@streambox/common-actuator';
import { configureLogging, RequestLogger } from '@streambox/common-logging';
import { correlationMiddleware } from '@streambox/common-correlation';
import { errorHandler, notFoundHandler, type ErrorSink } from '@streambox/common-exception';
import { basicAuth, isAuthorized, type AuthConfig } from '@streambox/common-security';
import { buildOpenApi, mountSwagger, type OpenApiInfo, type OperationSpec, type JsonSchema } from '@streambox/common-swagger';
import type { DiscoveryClient } from '@streambox/common-discovery';

export interface ServiceMetadata {
  name: string;
  version: string;
  description: string;
}

export interface ServiceAppOptions {
  service: ServiceMetadata;
  auth: AuthConfig;
  indicators?: HealthIndicator[];
  errorSink?: ErrorSink;
  /** Parse JSON bodies (disable for the gateway, which streams bodies untouched). */
  jsonBody?: boolean;
  /** When provided Swagger UI and /v3/api-docs are published. */
  openApi?: { info?: Partial<OpenApiInfo>; operations: OperationSpec[]; schemas?: Record<string, JsonSchema> };
  /** Register routes; runs after security/actuator/swagger and before the error handlers. */
  routes: (app: Express) => void;
}

const DEFAULT_PUBLIC_PATHS = ['/actuator/health*', '/swagger-ui*', '/v3/api-docs*'];
const httpLogger = new RequestLogger('http');

/**
 * Builds an Express app with the standard cross-cutting pipeline (the equivalent of the Spring Boot
 * starter): correlation id -> request log/metrics -> body parsing -> basic auth -> actuator ->
 * swagger -> routes -> 404 -> global error handler.
 */
export function createServiceApp(options: ServiceAppOptions): Express {
  const app = express();
  const metrics = new MetricsRegistry();
  app.disable('x-powered-by');

  app.use(correlationMiddleware());
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(metricsMiddleware(metrics));
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      const level = req.path.startsWith('/actuator') ? 'debug' : 'info';
      httpLogger[level](req.requestId, `${req.method} ${req.originalUrl} -> ${res.statusCode}`, {
        durationMs: Date.now() - started,
      });
    });
    next();
  });

  if (options.jsonBody !== false) app.use(express.json({ limit: '100kb' }));

  const auth: AuthConfig = {
    ...options.auth,
    publicPaths: [...DEFAULT_PUBLIC_PATHS, ...(options.auth.publicPaths ?? [])],
  };
  app.use(basicAuth(auth));

  app.use(
    '/actuator',
    actuatorRouter({
      serviceName: options.service.name,
      version: options.service.version,
      description: options.service.description,
      indicators: options.indicators,
      metrics,
      canShowDetails: (req) => isAuthorized(auth, req),
    }),
  );

  if (options.openApi) {
    const info: OpenApiInfo = {
      title: options.openApi.info?.title ?? options.service.name,
      description: options.openApi.info?.description ?? options.service.description,
      version: options.openApi.info?.version ?? options.service.version,
    };
    mountSwagger(app, buildOpenApi(info, options.openApi.operations, { authEnabled: auth.enabled, schemas: options.openApi.schemas }));
  }

  options.routes(app);

  app.use(notFoundHandler());
  app.use(errorHandler({ errorSink: options.errorSink }));
  return app;
}

export interface StartServiceOptions {
  app: Express;
  service: ServiceMetadata;
  port: number;
  logLevel?: string;
  prettyLogs?: boolean;
  discovery?: DiscoveryClient;
  /** Close resources (database connections...) during graceful shutdown. */
  onShutdown?: () => Promise<void>;
}

export function initLogging(serviceName: string, level: string, pretty: boolean): void {
  configureLogging({ service: serviceName, level, pretty });
}

/** Starts listening, registers with service discovery and installs graceful-shutdown handlers. */
export function startService(options: StartServiceOptions): Promise<Server> {
  const logger = new RequestLogger('bootstrap', 'context');
  return new Promise((resolve, reject) => {
    const server = options.app.listen(options.port, () => {
      logger.info('startup', `${options.service.name} listening on port ${options.port}`, {
        swagger: `http://localhost:${options.port}/swagger-ui.html`,
        health: `http://localhost:${options.port}/actuator/health`,
      });
      void options.discovery?.start();
      resolve(server);
    });
    server.on('error', reject);

    let shuttingDown = false;
    const shutdown = (signal: string): void => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info('shutdown', `${signal} received, shutting down`);
      const force = setTimeout(() => process.exit(1), 10_000);
      force.unref();
      void (async () => {
        await options.discovery?.stop();
        await new Promise<void>((done) => server.close(() => done()));
        await options.onShutdown?.();
        process.exit(0);
      })();
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  });
}
