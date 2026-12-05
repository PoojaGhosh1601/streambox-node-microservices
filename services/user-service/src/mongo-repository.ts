import mongoose, { Schema, Types, type Model } from 'mongoose';
import { ConflictError } from '@streambox/common-exception';
import { isDuplicateKeyError } from '@streambox/common-mongodb';
import type { User, UserRepository } from './domain';

interface UserDoc {
  _id: Types.ObjectId;
  name: string;
  email: string;
  active: boolean;
}

const userSchema = new Schema<UserDoc>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    active: { type: Boolean, default: true },
  },
  { collection: 'users', versionKey: false },
);

const UserModel = mongoose.models['User'] ?? mongoose.model<UserDoc>('User', userSchema);
const Users = UserModel as Model<UserDoc>;

const toUser = (doc: UserDoc): User => ({
  userId: doc._id.toString(),
  name: doc.name,
  email: doc.email,
  active: doc.active,
});

const duplicateEmail = (): ConflictError => new ConflictError('A user with this email already exists');

/** MongoDB adapter (collection `users`, unique index on email). */
export class MongoUserRepository implements UserRepository {
  async create(data: { name: string; email: string }): Promise<User> {
    try {
      return toUser(await Users.create({ ...data, active: true }));
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateEmail();
      throw error;
    }
  }

  async findById(userId: string): Promise<User | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    const doc = await Users.findById(userId).exec();
    return doc ? toUser(doc) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const doc = await Users.findOne({ email }).exec();
    return doc ? toUser(doc) : null;
  }

  async existsByEmail(email: string): Promise<boolean> {
    return (await Users.exists({ email })) !== null;
  }

  async update(user: User): Promise<User | null> {
    if (!Types.ObjectId.isValid(user.userId)) return null;
    try {
      const doc = await Users.findByIdAndUpdate(
        user.userId,
        { name: user.name, email: user.email, active: user.active },
        { new: true },
      ).exec();
      return doc ? toUser(doc) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) throw duplicateEmail();
      throw error;
    }
  }
}
