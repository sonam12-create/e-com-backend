import { z } from 'zod';
import { RoleName } from '../../shared/constants.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(255));

/** bcrypt only uses the first 72 bytes, so longer passwords are rejected, not truncated. */
const newPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((p) => Buffer.byteLength(p, 'utf8') <= 72, 'Password must be at most 72 bytes');

/** Public sign-up may only pick customer or seller. Admin is never self-assignable. */
export const SELF_ASSIGNABLE_ROLES = [RoleName.CUSTOMER, RoleName.SELLER] as const;

export const registerSchema = z.strictObject({
  email,
  password: newPassword,
  name: z.string().trim().min(1).max(100),
  role: z.enum(SELF_ASSIGNABLE_ROLES).default(RoleName.CUSTOMER),
});

export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(200),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
