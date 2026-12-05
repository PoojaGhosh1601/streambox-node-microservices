export interface User {
  userId: string;
  name: string;
  email: string;
  active: boolean;
}

export interface UserRepository {
  create(data: { name: string; email: string }): Promise<User>;
  findById(userId: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  existsByEmail(email: string): Promise<boolean>;
  /** Persists name/email/active of an existing user; returns null when it no longer exists. */
  update(user: User): Promise<User | null>;
}
