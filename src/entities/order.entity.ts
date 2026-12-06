import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  type Relation,
} from 'typeorm';
import { BaseModel, MONEY } from './base.entity.js';
import { ORDER_STATUSES, OrderStatus } from '../shared/constants.js';
import type { User } from './user.entity.js';
import type { OrderItem } from './order-item.entity.js';

@Entity('orders')
@Index('IDX_orders_user_id_created_at', ['userId', 'createdAt'])
@Check('CHK_orders_total_non_negative', `"total_amount" >= 0`)
export class Order extends BaseModel {
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({
    type: 'enum',
    enum: ORDER_STATUSES,
    enumName: 'order_status',
    default: OrderStatus.PENDING,
  })
  status: OrderStatus;

  @Column(MONEY)
  totalAmount: string;

  @ManyToOne('User', (user: User) => user.orders, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @OneToMany('OrderItem', (item: OrderItem) => item.order)
  items: Relation<OrderItem[]>;
}
