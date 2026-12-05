import type { Express } from 'express';
import type { AuditService } from '@streambox/common-audit';
import type { HealthIndicator } from '@streambox/common-actuator';
import type { ErrorSink } from '@streambox/common-exception';
import type { AuthConfig } from '@streambox/common-security';
import { createServiceApp, type ServiceMetadata } from '@streambox/common-web';
import { subscriptionsRouter } from './controllers/subscriptions';
import type { SubscriptionRepository, UserDirectory } from './domain';
import { operations, schemas } from './openapi';
import { SubscriptionService } from './subscription.service';

export const SERVICE: ServiceMetadata = {
  name: 'subscription',
  version: '1.0.0',
  description: 'API for managing user subscriptions.',
};

export interface SubscriptionAppDependencies {
  repository: SubscriptionRepository;
  users: UserDirectory;
  audit: AuditService;
  auth: AuthConfig;
  indicators?: HealthIndicator[];
  errorSink?: ErrorSink;
  clock?: () => Date;
}

export function buildApp(deps: SubscriptionAppDependencies): Express {
  const service = new SubscriptionService(deps.repository, deps.users, deps.audit, deps.clock);
  return createServiceApp({
    service: SERVICE,
    auth: deps.auth,
    indicators: deps.indicators,
    errorSink: deps.errorSink,
    openApi: { info: { title: 'Streambox Subscription Service' }, operations, schemas },
    routes: (app) => {
      app.use('/api/v1/subscriptions', subscriptionsRouter(service));
    },
  });
}
