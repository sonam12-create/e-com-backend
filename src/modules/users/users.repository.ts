import { In, type DataSource, type Repository } from 'typeorm';
import { Role, User, UserRole } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import type { RoleName } from '../../shared/constants.js';
import { likePattern, pgErrorCode, PG_UNIQUE_VIOLATION } from '../../shared/db-errors.js';
import { skipFor, type PageQuery } from '../../shared/pagination.js';

export interface NewUser {
  email: string;
  passwordHash: string;
  name: string;
}

export interface UserListFilter extends PageQuery {
  search?: string;
  role?: RoleName;
  isActive?: boolean;
}

export class UsersRepository {
  private readonly users: Repository<User>;

  constructor(private readonly dataSource: DataSource) {
    this.users = dataSource.getRepository(User);
  }

  /** Loads the user with roles. */
  findById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id }, relations: { userRoles: { role: true } } });
  }

  /** Only place that reads passwordHash (it is `select: false` on the entity). */
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .leftJoinAndSelect('user.userRoles', 'userRole')
      .leftJoinAndSelect('userRole.role', 'role')
      .where('user.email = :email', { email: email.toLowerCase() })
      .getOne();
  }

  async list(filter: UserListFilter): Promise<[User[], number]> {
    const qb = this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.userRoles', 'userRole')
      .leftJoinAndSelect('userRole.role', 'role')
      .orderBy('user.createdAt', 'DESC')
      .addOrderBy('user.id', 'ASC')
      .skip(skipFor(filter))
      .take(filter.limit);

    if (filter.search) {
      qb.andWhere('(user.email ILIKE :term OR user.name ILIKE :term)', {
        term: likePattern(filter.search),
      });
    }
    if (filter.isActive !== undefined) {
      qb.andWhere('user.isActive = :isActive', { isActive: filter.isActive });
    }
    if (filter.role) {
      // Filter with a subquery so the user's other roles are still loaded.
      qb.andWhere(
        `user.id IN (SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = :role)`,
        { role: filter.role },
      );
    }
    return qb.getManyAndCount();
  }

  /** Inserts the user and their role mappings atomically. Throws 409 on a taken email. */
  async createWithRoles(data: NewUser, roleNames: RoleName[]): Promise<User> {
    try {
      const userId = await this.dataSource.transaction(async (manager) => {
        const user = await manager.getRepository(User).save(manager.create(User, data));
        await this.insertRoles(
          manager.getRepository(UserRole),
          manager.getRepository(Role),
          user.id,
          roleNames,
        );
        return user.id;
      });
      return (await this.findById(userId))!;
    } catch (err) {
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) {
        throw AppError.conflict('Email is already registered');
      }
      throw err;
    }
  }

  async updateName(id: string, name: string): Promise<void> {
    await this.users.update(id, { name });
  }

  async setActive(id: string, isActive: boolean): Promise<void> {
    await this.users.update(id, { isActive });
  }

  /** Replaces the user's whole role set in one transaction. */
  async replaceRoles(userId: string, roleNames: RoleName[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const userRoles = manager.getRepository(UserRole);
      await userRoles.delete({ userId });
      await this.insertRoles(userRoles, manager.getRepository(Role), userId, roleNames);
    });
  }

  private async insertRoles(
    userRoles: Repository<UserRole>,
    roles: Repository<Role>,
    userId: string,
    roleNames: RoleName[],
  ): Promise<void> {
    const found = await roles.findBy({ name: In(roleNames) });
    if (found.length !== roleNames.length) throw new Error('Unknown role requested');
    await userRoles.insert(found.map((role) => ({ userId, roleId: role.id })));
  }
}
