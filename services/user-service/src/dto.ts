import { z } from 'zod';
import type { User } from './domain';

const nonBlank = z
  .string({ required_error: 'is required', invalid_type_error: 'must be a string' })
  .trim()
  .min(1, 'must not be blank');
const email = nonBlank.email('must be a well-formed email address');

export const createUserSchema = z.object({ name: nonBlank, email });
export const updateUserSchema = z.object({ name: nonBlank, email });
export const statusUpdateSchema = z.object({
  active: z.boolean({ required_error: 'is required', invalid_type_error: 'must be true or false' }),
});
export const emailQuerySchema = z.object({ email });

export interface UserV1Response {
  userId: string;
  name: string;
  email: string;
}
export interface UserV2Response extends UserV1Response {
  active: boolean;
}

export const toVersion1 = (user: User): UserV1Response => ({ userId: user.userId, name: user.name, email: user.email });
export const toVersion2 = (user: User): UserV2Response => ({ ...toVersion1(user), active: user.active });
