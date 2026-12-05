import { z } from 'zod';
import { SUBSCRIPTION_PLANS } from './domain';
import type { SubscriptionResponse } from './subscription.service';

export const createSubscriptionSchema = z.object({
  userId: z
    .string({ required_error: 'is required', invalid_type_error: 'must be a string' })
    .trim()
    .min(1, 'must not be blank'),
  plan: z.enum(SUBSCRIPTION_PLANS, {
    required_error: 'is required',
    invalid_type_error: `must be one of ${SUBSCRIPTION_PLANS.join(', ')}`,
  }),
});

/**
 * Field projections - the Node counterpart of the Java Jackson views.
 * `userEmail` is never exposed ("static filtering", like @JsonIgnore); summary/details are the
 * runtime-selected views ("dynamic filtering", like @JsonView).
 */
export function toSummaryRepresentation(r: SubscriptionResponse) {
  return {
    subscriptionId: r.subscriptionId,
    plan: r.plan,
    status: r.status,
    startDate: r.startDate,
    endDate: r.endDate,
  };
}

export function toDetailsRepresentation(r: SubscriptionResponse) {
  return {
    ...toSummaryRepresentation(r),
    userId: r.userId,
    userName: r.user.name,
    createdAt: r.createdAt,
    cancelledAt: r.cancelledAt,
  };
}
