import type { User } from '../../entities/index.js';
import type { RoleName } from '../../shared/constants.js';

/** Public shape of a user. Never includes passwordHash or token data. */
export interface UserDto {
  id: string;
  email: string;
  name: string;
  roles: RoleName[];
  isActive: boolean;
  createdAt: string;
}

/** `user.userRoles.role` must be loaded. */
export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roles: rolesOf(user),
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
  };
}

export function rolesOf(user: User): RoleName[] {
  return (user.userRoles ?? []).map((userRole) => userRole.role.name).sort();
}
