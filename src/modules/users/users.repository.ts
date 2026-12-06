import { In, QueryFailedError, type DataSource, type Repository } from 'typeorm';
import { Role, User, UserRole } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import type { RoleName } from '../../shared/constants.js';

const PG_UNIQUE_VIOLATION = '23505';

export interface NewUser {
  email: string;
  passwordHash: string;
  name: string;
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

  /** Inserts the user and their role mappings atomically. Throws 409 on a taken email. */
  async createWithRoles(data: NewUser, roleNames: RoleName[]): Promise<User> {
    try {
      const userId = await this.dataSource.transaction(async (manager) => {
        const roles = await manager.getRepository(Role).findBy({ name: In(roleNames) });
        if (roles.length !== roleNames.length) throw new Error('Unknown role requested');

        const user = await manager.getRepository(User).save(manager.create(User, data));
        await manager
          .getRepository(UserRole)
          .insert(roles.map((role) => ({ userId: user.id, roleId: role.id })));
        return user.id;
      });
      return (await this.findById(userId))!;
    } catch (err) {
      if (
        err instanceof QueryFailedError &&
        (err.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
      ) {
        throw AppError.conflict('Email is already registered');
      }
      throw err;
    }
  }
}
