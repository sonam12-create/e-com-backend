import { Column, Entity, OneToMany, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { RoleName } from '../shared/constants.js';
import type { UserRole } from './user-role.entity.js';

/** Lookup table of roles (customer, seller, admin), seeded by the initial migration. */
@Entity('roles')
export class Role extends BaseModel {
  @Column({ type: 'varchar', length: 30, unique: true })
  name: RoleName;

  @Column({ type: 'varchar', length: 255, default: '' })
  description: string;

  @OneToMany('UserRole', (userRole: UserRole) => userRole.role)
  userRoles: Relation<UserRole[]>;
}
