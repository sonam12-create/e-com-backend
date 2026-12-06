import {
  Check,
  Column,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  VersionColumn,
  type Relation,
} from 'typeorm';
import { BaseModel, MONEY } from './base.entity.js';
import type { User } from './user.entity.js';
import type { Category } from './category.entity.js';

@Entity('products')
@Check('CHK_products_stock_non_negative', `"stock" >= 0`)
@Check('CHK_products_price_non_negative', `"price" >= 0`)
export class Product extends BaseModel {
  @Index('IDX_products_seller_id')
  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId: string;

  @Index('IDX_products_category_id')
  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text', default: '' })
  description: string;

  /** numeric(12,2), returned by pg as a string (e.g. "19.99"). */
  @Column(MONEY)
  price: string;

  @Column({ type: 'int', default: 0 })
  stock: number;

  /** Optimistic-locking version, bumped by TypeORM on every save. */
  @VersionColumn()
  version: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @ManyToOne('User', (user: User) => user.products, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'seller_id' })
  seller: Relation<User>;

  @ManyToOne('Category', (category: Category) => category.products, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category>;
}
