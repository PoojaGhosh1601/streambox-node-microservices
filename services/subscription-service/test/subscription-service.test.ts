import { AuditService, MemoryAuditSink } from '@streambox/common-audit';
import { ConflictError } from '@streambox/common-exception';
import { describe, expect, it } from 'vitest';
import { InMemorySubscriptionRepository } from '../src/memory-repository';
import { SubscriptionNotFoundError, SubscriptionService } from '../src/subscription.service';
import { UserNotFoundError } from '../src/user-client';
import { FakeUserDirectory } from './helpers';

function setup(start = '2026-01-31T10:00:00.000Z') {
  const state = { now: new Date(start) };
  const audit = new MemoryAuditSink();
  const service = new SubscriptionService(
    new InMemorySubscriptionRepository(),
    new FakeUserDirectory(),
    new AuditService('subscription', [audit]),
    () => state.now,
  );
  return { service, state, audit };
}

describe('SubscriptionService', () => {
  it('creates an active subscription whose term follows the plan', async () => {
    const { service, audit } = setup();
    const monthly = await service.createSubscription('u1', 'MONTHLY', 'r1');
    expect(monthly.status).toBe('ACTIVE');
    expect(monthly.endDate.toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(monthly.user.name).toBe('Ada Lovelace');
    expect(audit.events[0]?.action).toBe('SUBSCRIPTION_CREATED');
  });

  it('gives ANNUAL subscriptions a one year term', async () => {
    const { service } = setup('2026-03-01T00:00:00.000Z');
    const annual = await service.createSubscription('u1', 'ANNUAL', 'r1');
    expect(annual.endDate.toISOString()).toBe('2027-03-01T00:00:00.000Z');
  });

  it('rejects a second active subscription with 409', async () => {
    const { service } = setup();
    await service.createSubscription('u1', 'MONTHLY', 'r1');
    await expect(service.createSubscription('u1', 'ANNUAL', 'r2')).rejects.toBeInstanceOf(ConflictError);
  });

  it('fails with UserNotFoundError for an unknown user', async () => {
    const { service } = setup();
    await expect(service.createSubscription('ghost', 'MONTHLY', 'r1')).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it('expires elapsed subscriptions and then allows a new one', async () => {
    const { service, state } = setup();
    const first = await service.createSubscription('u1', 'MONTHLY', 'r1');
    state.now = new Date('2026-03-01T00:00:00.000Z');
    expect((await service.getSubscription(first.subscriptionId, 'r2')).status).toBe('EXPIRED');
    await expect(service.getActiveSubscriptionForUser('u1', 'r3')).rejects.toBeInstanceOf(SubscriptionNotFoundError);
    const second = await service.createSubscription('u1', 'MONTHLY', 'r4');
    expect(second.status).toBe('ACTIVE');
    expect((await service.getSubscriptionsForUser('u1', 'r5')).map((s) => s.subscriptionId)).toEqual([
      second.subscriptionId,
      first.subscriptionId,
    ]);
  });

  it('cancels an active subscription, idempotently', async () => {
    const { service, state } = setup();
    const created = await service.createSubscription('u1', 'MONTHLY', 'r1');
    state.now = new Date('2026-02-05T00:00:00.000Z');
    const cancelled = await service.cancelSubscription(created.subscriptionId, 'r2');
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.cancelledAt?.toISOString()).toBe('2026-02-05T00:00:00.000Z');
    expect((await service.cancelSubscription(created.subscriptionId, 'r3')).status).toBe('CANCELLED');
  });

  it('refuses to cancel an expired subscription', async () => {
    const { service, state } = setup();
    const created = await service.createSubscription('u1', 'MONTHLY', 'r1');
    state.now = new Date('2026-04-01T00:00:00.000Z');
    await expect(service.cancelSubscription(created.subscriptionId, 'r2')).rejects.toBeInstanceOf(ConflictError);
  });

  it('renews an active subscription from its end date', async () => {
    const { service } = setup('2026-01-10T00:00:00.000Z');
    const created = await service.createSubscription('u1', 'MONTHLY', 'r1');
    const renewed = await service.renewSubscription(created.subscriptionId, 'r2');
    expect(renewed.startDate.toISOString()).toBe(created.endDate.toISOString());
    expect(renewed.endDate.toISOString()).toBe('2026-03-10T00:00:00.000Z');
  });

  it('renews a cancelled subscription starting now and clears cancelledAt', async () => {
    const { service, state } = setup('2026-01-10T00:00:00.000Z');
    const created = await service.createSubscription('u1', 'MONTHLY', 'r1');
    await service.cancelSubscription(created.subscriptionId, 'r2');
    state.now = new Date('2026-01-20T00:00:00.000Z');
    const renewed = await service.renewSubscription(created.subscriptionId, 'r3');
    expect(renewed.status).toBe('ACTIVE');
    expect(renewed.cancelledAt).toBeNull();
    expect(renewed.startDate.toISOString()).toBe('2026-01-20T00:00:00.000Z');
  });

  it('throws SubscriptionNotFoundError for unknown ids', async () => {
    const { service } = setup();
    await expect(service.getSubscription('missing', 'r1')).rejects.toBeInstanceOf(SubscriptionNotFoundError);
  });
});
