import { AuditService, MemoryAuditSink } from '@streambox/common-audit';
import { buildApp } from '../src/app';
import type { UserDirectory, UserSummary } from '../src/domain';
import { InMemorySubscriptionRepository } from '../src/memory-repository';
import { UserNotFoundError } from '../src/user-client';

export class FakeUserDirectory implements UserDirectory {
  readonly users = new Map<string, UserSummary>();
  failure?: Error;

  constructor() {
    this.users.set('u1', { userId: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', active: true });
  }

  async getUser(userId: string): Promise<UserSummary> {
    if (this.failure) throw this.failure;
    const user = this.users.get(userId);
    if (!user) throw new UserNotFoundError(userId);
    return user;
  }
}

export interface TestContext {
  now: Date;
  users: FakeUserDirectory;
  audit: MemoryAuditSink;
  repository: InMemorySubscriptionRepository;
}

export function createTestApp(initialNow = new Date('2026-01-31T10:00:00.000Z')) {
  const context: TestContext = {
    now: initialNow,
    users: new FakeUserDirectory(),
    audit: new MemoryAuditSink(),
    repository: new InMemorySubscriptionRepository(),
  };
  const app = buildApp({
    repository: context.repository,
    users: context.users,
    audit: new AuditService('subscription', [context.audit]),
    auth: { enabled: false, username: '', password: '' },
    clock: () => context.now,
  });
  return { app, context };
}
