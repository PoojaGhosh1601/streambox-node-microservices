import type { Express } from 'express';
import type {} from '@streambox/common-correlation';
import { AuditService } from '@streambox/common-audit';
import type { HealthIndicator } from '@streambox/common-actuator';
import type { ErrorSink } from '@streambox/common-exception';
import type { AuthConfig } from '@streambox/common-security';
import { createServiceApp, type ServiceMetadata } from '@streambox/common-web';
import { greetingRouter } from './controllers/greeting';
import { userResourcesRouter } from './controllers/user-resources';
import { usersRouter } from './controllers/users';
import { semanticUsersRouter, versionedUsersRouter } from './controllers/versioned-users';
import type { UserRepository } from './domain';
import { operations, schemas } from './openapi';
import { UserService } from './user.service';

export const SERVICE: ServiceMetadata = {
  name: 'user-service',
  version: '1.0.0',
  description: 'API for managing Streambox user accounts.',
};

export interface UserAppDependencies {
  repository: UserRepository;
  audit: AuditService;
  auth: AuthConfig;
  indicators?: HealthIndicator[];
  errorSink?: ErrorSink;
}

export function buildApp(deps: UserAppDependencies): Express {
  const service = new UserService(deps.repository, deps.audit);
  return createServiceApp({
    service: SERVICE,
    auth: deps.auth,
    indicators: deps.indicators,
    errorSink: deps.errorSink,
    openApi: { info: { title: 'Streambox User Service' }, operations, schemas },
    routes: (app) => {
      app.use('/api/v1/users', usersRouter(service));
      app.use('/api/v1/user-resources', userResourcesRouter(service));
      app.use('/api/versioned/users', versionedUsersRouter(service));
      app.use('/api/users', semanticUsersRouter(service));
      app.use(greetingRouter());
    },
  });
}
