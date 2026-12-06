import { AppError } from '../../shared/app-error.js';
import { RoleName } from '../../shared/constants.js';
import { paginate, type Paginated } from '../../shared/pagination.js';
import type { AuthUser } from '../../shared/types.js';
import type { RefreshTokenRepository } from '../auth/auth.repository.js';
import { toUserDto, type UserDto } from './users.dto.js';
import type { UsersRepository } from './users.repository.js';
import type {
  ListUsersQuery,
  SetRolesBody,
  SetStatusBody,
  UpdateUserBody,
} from './users.schema.js';

const isAdmin = (actor: AuthUser) => actor.roles.includes(RoleName.ADMIN);

export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly refreshTokens: RefreshTokenRepository,
  ) {}

  async list(query: ListUsersQuery): Promise<Paginated<UserDto>> {
    const [users, total] = await this.users.list(query);
    return paginate(users.map(toUserDto), total, query);
  }

  /** Admins can read anyone; everyone else only themselves. */
  async get(actor: AuthUser, id: string): Promise<UserDto> {
    this.assertSelfOrAdmin(actor, id);
    return toUserDto(await this.findOrThrow(id));
  }

  async update(actor: AuthUser, id: string, body: UpdateUserBody): Promise<UserDto> {
    this.assertSelfOrAdmin(actor, id);
    await this.findOrThrow(id);
    if (body.name !== undefined) await this.users.updateName(id, body.name);
    return toUserDto(await this.findOrThrow(id));
  }

  /** Admin only (enforced by the route). Replaces the full role set. */
  async setRoles(actor: AuthUser, id: string, { roles }: SetRolesBody): Promise<UserDto> {
    await this.findOrThrow(id);
    if (actor.id === id && !roles.includes(RoleName.ADMIN)) {
      throw AppError.badRequest('You cannot remove your own admin role');
    }
    await this.users.replaceRoles(id, roles);
    return toUserDto(await this.findOrThrow(id));
  }

  /** Admin only. Deactivating also ends all of the user's sessions. */
  async setStatus(actor: AuthUser, id: string, { isActive }: SetStatusBody): Promise<UserDto> {
    await this.findOrThrow(id);
    if (actor.id === id && !isActive) {
      throw AppError.badRequest('You cannot deactivate your own account');
    }
    await this.users.setActive(id, isActive);
    if (!isActive) await this.refreshTokens.revokeAllForUser(id);
    return toUserDto(await this.findOrThrow(id));
  }

  private assertSelfOrAdmin(actor: AuthUser, id: string): void {
    if (actor.id !== id && !isAdmin(actor)) throw AppError.forbidden();
  }

  private async findOrThrow(id: string) {
    const user = await this.users.findById(id);
    if (!user) throw AppError.notFound('User not found');
    return user;
  }
}
