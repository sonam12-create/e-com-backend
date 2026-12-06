import { Column, Entity, JoinColumn, OneToMany, OneToOne, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { User } from './user.entity.js';
import type { CartItem } from './cart-item.entity.js';

@Entity('carts')
export class Cart extends BaseModel {
  // Uniqueness comes from the one-to-one join column constraint.
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @OneToOne('User', (user: User) => user.cart, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @OneToMany('CartItem', (item: CartItem) => item.cart)
  items: Relation<CartItem[]>;
}
