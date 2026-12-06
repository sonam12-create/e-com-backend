import { Column, Entity, OneToMany, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { Product } from './product.entity.js';

@Entity('categories')
export class Category extends BaseModel {
  @Column({ type: 'varchar', length: 100, unique: true })
  name: string;

  @Column({ type: 'varchar', length: 120, unique: true })
  slug: string;

  @OneToMany('Product', (product: Product) => product.category)
  products: Relation<Product[]>;
}
