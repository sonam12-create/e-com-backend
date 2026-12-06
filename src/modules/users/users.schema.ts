import { z } from 'zod';
import { ROLE_NAMES } from '../../shared/constants.js';
import { paginationQuery } from '../../shared/pagination.js';
import { NON_EMPTY_MESSAGE, nonEmpty } from '../../shared/schemas.js';

export const listUsersQuery = paginationQuery.extend({
  search: z.string().trim().min(1).max(100).optional(),
  role: z.enum(ROLE_NAMES).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

/** Users may only change their display name; email/roles/status have their own flows. */
export const updateUserBody = z
  .strictObject({ name: z.string().trim().min(1).max(100).optional() })
  .refine(nonEmpty, NON_EMPTY_MESSAGE);

export const setRolesBody = z.strictObject({
  roles: z
    .array(z.enum(ROLE_NAMES))
    .min(1, 'A user needs at least one role')
    .max(ROLE_NAMES.length)
    .transform((roles) => [...new Set(roles)].sort()),
});

export const setStatusBody = z.strictObject({ isActive: z.boolean() });

export type ListUsersQuery = z.infer<typeof listUsersQuery>;
export type UpdateUserBody = z.infer<typeof updateUserBody>;
export type SetRolesBody = z.infer<typeof setRolesBody>;
export type SetStatusBody = z.infer<typeof setStatusBody>;
