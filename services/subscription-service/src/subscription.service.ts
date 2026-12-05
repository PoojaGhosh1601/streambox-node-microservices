import type { AuditService } from '@streambox/common-audit';
import { ConflictError, NotFoundError } from '@streambox/common-exception';
import { RequestLogger } from '@streambox/common-logging';
import {
  addPlanTerm,
  type Subscription,
  type SubscriptionPlan,
  type SubscriptionRepository,
  type UserDirectory,
  type UserSummary,
} from './domain';

export class SubscriptionNotFoundError extends NotFoundError {
  constructor(subscriptionId: string) {
    super(`Subscription not found: ${subscriptionId}`);
  }
}

export interface SubscriptionResponse {
  subscriptionId: string;
  userId: string;
  user: UserSummary;
  plan: SubscriptionPlan;
  status: Subscription['status'];
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  cancelledAt: Date | null;
}

const toResponse = (s: Subscription, user: UserSummary): SubscriptionResponse => ({
  subscriptionId: s.subscriptionId,
  userId: s.userId,
  user,
  plan: s.plan,
  status: s.status,
  startDate: s.startDate,
  endDate: s.endDate,
  createdAt: s.createdAt,
  cancelledAt: s.cancelledAt,
});

export class SubscriptionService {
  private readonly logger = new RequestLogger('SubscriptionService');

  constructor(
    private readonly repository: SubscriptionRepository,
    private readonly users: UserDirectory,
    private readonly audit: AuditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async createSubscription(userId: string, plan: SubscriptionPlan, requestId: string): Promise<SubscriptionResponse> {
    const user = await this.users.getUser(userId, requestId);
    const now = this.clock();
    await this.expireElapsed(userId, now);
    if (await this.repository.findCurrentActive(userId, now)) {
      this.logger.warn(requestId, 'Subscription creation rejected: user already has an active subscription', { userId });
      throw new ConflictError('User already has an active subscription');
    }
    const saved = await this.repository.create({
      userId,
      plan,
      status: 'ACTIVE',
      startDate: now,
      endDate: addPlanTerm(plan, now),
      createdAt: now,
      cancelledAt: null,
    });
    this.logger.info(requestId, 'Created subscription', { subscriptionId: saved.subscriptionId, userId, plan });
    await this.audit.record({
      action: 'SUBSCRIPTION_CREATED',
      resourceType: 'Subscription',
      resourceId: saved.subscriptionId,
      requestId,
      metadata: { userId, plan },
    });
    return toResponse(saved, user);
  }

  async getSubscription(subscriptionId: string, requestId: string): Promise<SubscriptionResponse> {
    const subscription = await this.expireIfElapsed(await this.find(subscriptionId), this.clock());
    const user = await this.users.getUser(subscription.userId, requestId);
    return toResponse(subscription, user);
  }

  async getSubscriptionsForUser(userId: string, requestId: string): Promise<SubscriptionResponse[]> {
    const user = await this.users.getUser(userId, requestId);
    await this.expireElapsed(userId, this.clock());
    return (await this.repository.findAllByUserId(userId)).map((s) => toResponse(s, user));
  }

  async getActiveSubscriptionForUser(userId: string, requestId: string): Promise<SubscriptionResponse> {
    const user = await this.users.getUser(userId, requestId);
    const now = this.clock();
    await this.expireElapsed(userId, now);
    const active = await this.repository.findCurrentActive(userId, now);
    if (!active) throw new SubscriptionNotFoundError(`active for user ${userId}`);
    return toResponse(active, user);
  }

  async cancelSubscription(subscriptionId: string, requestId: string): Promise<SubscriptionResponse> {
    const now = this.clock();
    const subscription = await this.expireIfElapsed(await this.find(subscriptionId), now);
    if (subscription.status === 'CANCELLED') {
      return toResponse(subscription, await this.users.getUser(subscription.userId, requestId));
    }
    if (subscription.status !== 'ACTIVE') {
      this.logger.warn(requestId, 'Subscription cancellation rejected', { subscriptionId, status: subscription.status });
      throw new ConflictError('Only an active subscription can be cancelled');
    }
    const user = await this.users.getUser(subscription.userId, requestId);
    const saved = await this.repository.save({ ...subscription, status: 'CANCELLED', cancelledAt: now });
    this.logger.info(requestId, 'Cancelled subscription', { subscriptionId });
    await this.audit.record({
      action: 'SUBSCRIPTION_CANCELLED',
      resourceType: 'Subscription',
      resourceId: subscriptionId,
      requestId,
    });
    return toResponse(saved, user);
  }

  async renewSubscription(subscriptionId: string, requestId: string): Promise<SubscriptionResponse> {
    const now = this.clock();
    const subscription = await this.expireIfElapsed(await this.find(subscriptionId), now);
    await this.expireElapsed(subscription.userId, now);
    if (
      subscription.status !== 'ACTIVE' &&
      (await this.repository.findCurrentActive(subscription.userId, now, subscriptionId))
    ) {
      this.logger.warn(requestId, 'Subscription renewal rejected: user already has another active subscription', {
        userId: subscription.userId,
      });
      throw new ConflictError('User already has another active subscription');
    }
    const nextStart = subscription.status === 'ACTIVE' && subscription.endDate > now ? subscription.endDate : now;
    const user = await this.users.getUser(subscription.userId, requestId);
    const saved = await this.repository.save({
      ...subscription,
      startDate: nextStart,
      endDate: addPlanTerm(subscription.plan, nextStart),
      status: 'ACTIVE',
      cancelledAt: null,
    });
    this.logger.info(requestId, 'Renewed subscription', { subscriptionId, plan: subscription.plan });
    await this.audit.record({
      action: 'SUBSCRIPTION_RENEWED',
      resourceType: 'Subscription',
      resourceId: subscriptionId,
      requestId,
    });
    return toResponse(saved, user);
  }

  private async find(subscriptionId: string): Promise<Subscription> {
    const subscription = await this.repository.findById(subscriptionId);
    if (!subscription) throw new SubscriptionNotFoundError(subscriptionId);
    return subscription;
  }

  private async expireElapsed(userId: string, now: Date): Promise<void> {
    const active = await this.repository.findAllByUserIdAndStatus(userId, 'ACTIVE');
    for (const subscription of active) await this.expireIfElapsed(subscription, now);
  }

  private async expireIfElapsed(subscription: Subscription, now: Date): Promise<Subscription> {
    if (subscription.status === 'ACTIVE' && subscription.endDate <= now) {
      return this.repository.save({ ...subscription, status: 'EXPIRED' });
    }
    return subscription;
  }
}
