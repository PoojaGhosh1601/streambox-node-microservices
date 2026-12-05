import { addMonthsUtc, addYearsUtc } from '@streambox/common-util';

export const SUBSCRIPTION_PLANS = ['MONTHLY', 'ANNUAL'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];
export type SubscriptionStatus = 'ACTIVE' | 'CANCELLED' | 'EXPIRED';

export interface Subscription {
  subscriptionId: string;
  userId: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  cancelledAt: Date | null;
}

export type NewSubscription = Omit<Subscription, 'subscriptionId'>;

/** MONTHLY = 1 calendar month, ANNUAL = 1 calendar year (UTC). */
export function addPlanTerm(plan: SubscriptionPlan, from: Date): Date {
  return plan === 'MONTHLY' ? addMonthsUtc(from, 1) : addYearsUtc(from, 1);
}

export interface SubscriptionRepository {
  create(data: NewSubscription): Promise<Subscription>;
  save(subscription: Subscription): Promise<Subscription>;
  findById(subscriptionId: string): Promise<Subscription | null>;
  /** Newest first. */
  findAllByUserId(userId: string): Promise<Subscription[]>;
  findAllByUserIdAndStatus(userId: string, status: SubscriptionStatus): Promise<Subscription[]>;
  /** Newest ACTIVE subscription whose endDate is after `now`, optionally excluding one id. */
  findCurrentActive(userId: string, now: Date, excludeSubscriptionId?: string): Promise<Subscription | null>;
}

export interface UserSummary {
  userId: string;
  name: string;
  email: string;
  active: boolean;
}

/** Port to the user service; the real adapter is UserServiceClient. */
export interface UserDirectory {
  getUser(userId: string, requestId: string): Promise<UserSummary>;
}
