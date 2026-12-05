import mongoose, { Schema, Types, type Model } from 'mongoose';
import type { NewSubscription, Subscription, SubscriptionPlan, SubscriptionRepository, SubscriptionStatus } from './domain';

interface SubscriptionDoc {
  _id: Types.ObjectId;
  userId: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  cancelledAt: Date | null;
}

const subscriptionSchema = new Schema<SubscriptionDoc>(
  {
    userId: { type: String, required: true },
    plan: { type: String, enum: ['MONTHLY', 'ANNUAL'], required: true },
    status: { type: String, enum: ['ACTIVE', 'CANCELLED', 'EXPIRED'], required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    createdAt: { type: Date, required: true },
    cancelledAt: { type: Date, default: null },
  },
  { collection: 'subscriptions', versionKey: false },
);
subscriptionSchema.index({ userId: 1, createdAt: -1 }, { name: 'user_created_at_idx' });

const Subscriptions = (mongoose.models['Subscription'] ??
  mongoose.model<SubscriptionDoc>('Subscription', subscriptionSchema)) as Model<SubscriptionDoc>;

const toSubscription = (doc: SubscriptionDoc): Subscription => ({
  subscriptionId: doc._id.toString(),
  userId: doc.userId,
  plan: doc.plan,
  status: doc.status,
  startDate: doc.startDate,
  endDate: doc.endDate,
  createdAt: doc.createdAt,
  cancelledAt: doc.cancelledAt ?? null,
});

/** MongoDB adapter (collection `subscriptions`, compound index on userId + createdAt). */
export class MongoSubscriptionRepository implements SubscriptionRepository {
  async create(data: NewSubscription): Promise<Subscription> {
    return toSubscription(await Subscriptions.create(data));
  }

  async save(subscription: Subscription): Promise<Subscription> {
    const { subscriptionId, ...fields } = subscription;
    const doc = await Subscriptions.findByIdAndUpdate(subscriptionId, fields, { new: true }).exec();
    if (!doc) throw new Error(`Subscription ${subscriptionId} disappeared while saving`);
    return toSubscription(doc);
  }

  async findById(subscriptionId: string): Promise<Subscription | null> {
    if (!Types.ObjectId.isValid(subscriptionId)) return null;
    const doc = await Subscriptions.findById(subscriptionId).exec();
    return doc ? toSubscription(doc) : null;
  }

  async findAllByUserId(userId: string): Promise<Subscription[]> {
    const docs = await Subscriptions.find({ userId }).sort({ createdAt: -1 }).exec();
    return docs.map(toSubscription);
  }

  async findAllByUserIdAndStatus(userId: string, status: SubscriptionStatus): Promise<Subscription[]> {
    const docs = await Subscriptions.find({ userId, status }).sort({ createdAt: -1 }).exec();
    return docs.map(toSubscription);
  }

  async findCurrentActive(userId: string, now: Date, excludeSubscriptionId?: string): Promise<Subscription | null> {
    const filter: Record<string, unknown> = { userId, status: 'ACTIVE', endDate: { $gt: now } };
    if (excludeSubscriptionId && Types.ObjectId.isValid(excludeSubscriptionId)) {
      filter._id = { $ne: new Types.ObjectId(excludeSubscriptionId) };
    }
    const doc = await Subscriptions.findOne(filter).sort({ createdAt: -1 }).exec();
    return doc ? toSubscription(doc) : null;
  }
}
