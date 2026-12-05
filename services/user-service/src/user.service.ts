import type { AuditService } from '@streambox/common-audit';
import { BadRequestError, ConflictError, NotFoundError } from '@streambox/common-exception';
import { RequestLogger } from '@streambox/common-logging';
import { isBlank, normalizeEmail } from '@streambox/common-util';
import type { User, UserRepository } from './domain';

export class UserNotFoundError extends NotFoundError {
  constructor() {
    super('User not found');
  }
}

export class UserService {
  private readonly logger = new RequestLogger('UserService');

  constructor(
    private readonly repository: UserRepository,
    private readonly audit: AuditService,
  ) {}

  async createUser(name: string, email: string, requestId: string): Promise<User> {
    const validName = this.required(name, 'name', requestId);
    const normalizedEmail = this.email(email, requestId);
    if (await this.op(requestId, 'check email uniqueness', () => this.repository.existsByEmail(normalizedEmail))) {
      this.logger.warn(requestId, 'User creation rejected: email is already registered');
      throw new ConflictError('A user with this email already exists');
    }
    const user = await this.op(requestId, 'save new user', () =>
      this.repository.create({ name: validName, email: normalizedEmail }),
    );
    await this.audit.record({ action: 'USER_CREATED', resourceType: 'User', resourceId: user.userId, requestId });
    return user;
  }

  async getUserByEmail(email: string, requestId: string): Promise<User> {
    const normalizedEmail = this.email(email, requestId);
    const user = await this.op(requestId, 'find user by email', () => this.repository.findByEmail(normalizedEmail));
    if (!user) {
      this.logger.warn(requestId, 'User lookup failed: no user found for email');
      throw new UserNotFoundError();
    }
    return user;
  }

  getUser(userId: string, requestId: string): Promise<User> {
    return this.findUser(userId, requestId);
  }

  async updateUser(userId: string, name: string, email: string, requestId: string): Promise<User> {
    const user = await this.findUser(userId, requestId);
    const normalizedEmail = this.email(email, requestId);
    const existing = await this.op(requestId, 'check email uniqueness', () =>
      this.repository.findByEmail(normalizedEmail),
    );
    if (existing && existing.userId !== userId) {
      this.logger.warn(requestId, 'User update rejected: email is already registered', { userId });
      throw new ConflictError('A user with this email already exists');
    }
    const updated = await this.save({ ...user, name: this.required(name, 'name', requestId), email: normalizedEmail }, requestId);
    await this.audit.record({ action: 'USER_UPDATED', resourceType: 'User', resourceId: userId, requestId });
    return updated;
  }

  async updateUserStatus(userId: string, active: boolean | undefined | null, requestId: string): Promise<User> {
    if (active === undefined || active === null) {
      this.logger.warn(requestId, 'Status update rejected: active is required', { userId });
      throw new BadRequestError('active is required');
    }
    const user = await this.findUser(userId, requestId);
    const updated = await this.save({ ...user, active }, requestId);
    await this.audit.record({
      action: active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      resourceType: 'User',
      resourceId: userId,
      requestId,
    });
    return updated;
  }

  async deactivateUser(userId: string, requestId: string): Promise<void> {
    const user = await this.findUser(userId, requestId);
    await this.save({ ...user, active: false }, requestId);
    await this.audit.record({ action: 'USER_DEACTIVATED', resourceType: 'User', resourceId: userId, requestId });
  }

  private async findUser(userId: string, requestId: string): Promise<User> {
    const user = await this.op(requestId, 'find user by ID', () => this.repository.findById(userId));
    if (!user) {
      this.logger.warn(requestId, 'User lookup failed: user not found', { userId });
      throw new UserNotFoundError();
    }
    return user;
  }

  private async save(user: User, requestId: string): Promise<User> {
    const saved = await this.op(requestId, 'save user changes', () => this.repository.update(user));
    if (!saved) throw new UserNotFoundError();
    return saved;
  }

  private async op<T>(requestId: string, operation: string, call: () => Promise<T>): Promise<T> {
    this.logger.debug(requestId, `Starting repository operation: ${operation}`);
    try {
      const result = await call();
      this.logger.debug(requestId, `Completed repository operation: ${operation}`);
      return result;
    } catch (error) {
      this.logger.error(requestId, `Repository operation failed: ${operation}`, { err: error });
      throw error;
    }
  }

  private required(value: string, field: string, requestId: string): string {
    if (isBlank(value)) {
      this.logger.warn(requestId, `Request rejected: ${field} is required`);
      throw new BadRequestError(`${field} is required`);
    }
    return value.trim();
  }

  private email(value: string, requestId: string): string {
    return normalizeEmail(this.required(value, 'email', requestId));
  }
}
