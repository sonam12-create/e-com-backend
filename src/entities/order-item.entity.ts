import { Check, Column, Entity, JoinColumn, ManyToOne, type Relation } from 'typeorm';
import { BaseModel, MONEY } from './base.entity.js';
import type { Order } from './order.entity.js';
import type { Product } from './product.entity.js';

@Entity('order_items')
@Check('CHK_order_items_quantity_positive', `"quantity" > 0`)
@Check('CHK_order_items_unit_price_non_negative', `"unit_price" >= 0`)
export class OrderItem extends BaseModel {
  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId: string;

  @Column({ type: 'int' })
  quantity: number;

  /** Price snapshot at checkout; later product price changes do not affect past orders. */
  @Column(MONEY)
  unitPrice: string;

  @ManyToOne('Order', (order: Order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order>;

  @ManyToOne('Product', { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id' })
  product: Relation<Product>;
}
