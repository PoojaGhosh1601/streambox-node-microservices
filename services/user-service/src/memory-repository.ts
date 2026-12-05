import { randomBytes } from 'node:crypto';
import { ConflictError } from '@streambox/common-exception';
import type { User, UserRepository } from './domain';

/** In-memory adapter used by the tests (and handy for running without MongoDB). */
export class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<string, User>();

  async create(data: { name: string; email: string }): Promise<User> {
    if (await this.existsByEmail(data.email)) throw new ConflictError('A user with this email already exists');
    const user: User = { userId: randomBytes(12).toString('hex'), name: data.name, email: data.email, active: true };
    this.users.set(user.userId, user);
    return { ...user };
  }

  async findById(userId: string): Promise<User | null> {
    const user = this.users.get(userId);
    return user ? { ...user } : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const user = [...this.users.values()].find((candidate) => candidate.email === email);
    return user ? { ...user } : null;
  }

  async existsByEmail(email: string): Promise<boolean> {
    return (await this.findByEmail(email)) !== null;
  }

  async update(user: User): Promise<User | null> {
    if (!this.users.has(user.userId)) return null;
    this.users.set(user.userId, { ...user });
    return { ...user };
  }
}
