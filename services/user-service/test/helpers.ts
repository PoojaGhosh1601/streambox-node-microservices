import { AuditService, MemoryAuditSink } from '@streambox/common-audit';
import type { Express } from 'express';
import { buildApp } from '../src/app';
import { InMemoryUserRepository } from '../src/memory-repository';

export const AUTH = { enabled: true, username: 'user', password: 'password' };
export const credentials = { user: AUTH.username, pass: AUTH.password };

export function createTestApp(auth = { ...AUTH, enabled: false }): { app: Express; audit: MemoryAuditSink } {
  const audit = new MemoryAuditSink();
  const app = buildApp({
    repository: new InMemoryUserRepository(),
    audit: new AuditService('user-service', [audit]),
    auth,
  });
  return { app, audit };
}
