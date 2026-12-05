import { randomBytes } from 'node:crypto';
import type { NewSubscription, Subscription, SubscriptionRepository, SubscriptionStatus } from './domain';

const copy = (s: Subscription): Subscription => ({ ...s });

export class InMemorySubscriptionRepository implements SubscriptionRepository {
  private readonly items = new Map<string, Subscription>();

  async create(data: NewSubscription): Promise<Subscription> {
    const subscription: Subscription = { ...data, subscriptionId: randomBytes(12).toString('hex') };
    this.items.set(subscription.subscriptionId, subscription);
    return copy(subscription);
  }

  async save(subscription: Subscription): Promise<Subscription> {
    this.items.set(subscription.subscriptionId, copy(subscription));
    return copy(subscription);
  }

  async findById(subscriptionId: string): Promise<Subscription | null> {
    const found = this.items.get(subscriptionId);
    return found ? copy(found) : null;
  }

  async findAllByUserId(userId: string): Promise<Subscription[]> {
    return [...this.items.values()]
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(copy);
  }

  async findAllByUserIdAndStatus(userId: string, status: SubscriptionStatus): Promise<Subscription[]> {
    return (await this.findAllByUserId(userId)).filter((s) => s.status === status);
  }

  async findCurrentActive(userId: string, now: Date, excludeSubscriptionId?: string): Promise<Subscription | null> {
    const found = (await this.findAllByUserId(userId)).find(
      (s) => s.status === 'ACTIVE' && s.endDate > now && s.subscriptionId !== excludeSubscriptionId,
    );
    return found ?? null;
  }
}
