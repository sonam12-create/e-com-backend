import { Check, Column, Entity, OneToMany, OneToOne, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { UserRole } from './user-role.entity.js';
import type { Address } from './address.entity.js';
import type { Product } from './product.entity.js';
import type { Order } from './order.entity.js';
import type { Cart } from './cart.entity.js';
import type { RefreshToken } from './refresh-token.entity.js';

@Entity('users')
@Check('CHK_users_email_lowercase', `"email" = lower("email")`)
export class User extends BaseModel {
  @Column({
    type: 'varchar',
    length: 255,
    unique: true,
    transformer: { to: (v?: string) => v?.trim().toLowerCase(), from: (v: string) => v },
  })
  email: string;

  /** Never selected unless explicitly asked for (`addSelect`). */
  @Column({ type: 'varchar', length: 255, select: false })
  passwordHash: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** A user can hold several roles (e.g. seller + customer). */
  @OneToMany('UserRole', (userRole: UserRole) => userRole.user)
  userRoles: Relation<UserRole[]>;

  /** A user can have several saved addresses. */
  @OneToMany('Address', (address: Address) => address.user)
  addresses: Relation<Address[]>;

  @OneToMany('Product', (product: Product) => product.seller)
  products: Relation<Product[]>;

  @OneToMany('Order', (order: Order) => order.user)
  orders: Relation<Order[]>;

  @OneToOne('Cart', (cart: Cart) => cart.user)
  cart: Relation<Cart>;

  @OneToMany('RefreshToken', (token: RefreshToken) => token.user)
  refreshTokens: Relation<RefreshToken[]>;
}
