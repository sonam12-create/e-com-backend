import { Column, Entity, Index, JoinColumn, ManyToOne, Unique, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { User } from './user.entity.js';
import type { Role } from './role.entity.js';

/** Mapping row: one user can hold many roles, and a role belongs to many users. */
@Entity('user_roles')
@Unique('UQ_user_roles_user_role', ['userId', 'roleId'])
export class UserRole extends BaseModel {
  /** Lookups by user are served by the unique (user_id, role_id) index. */
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Index('IDX_user_roles_role_id')
  @Column({ name: 'role_id', type: 'uuid' })
  roleId: string;

  @ManyToOne('User', (user: User) => user.userRoles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @ManyToOne('Role', (role: Role) => role.userRoles, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role_id' })
  role: Relation<Role>;
}
