import { Check, Column, Entity, Index, JoinColumn, ManyToOne, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { User } from './user.entity.js';

/**
 * A saved postal address. One user has many addresses; at most one of them is the
 * default (partial unique index on user_id WHERE is_default).
 */
@Entity('addresses')
@Check('CHK_addresses_country_code', `"country_code" ~ '^[A-Z]{2}$'`)
@Index('UQ_addresses_one_default_per_user', ['userId'], {
  unique: true,
  where: '"is_default" = true',
})
export class Address extends BaseModel {
  @Index('IDX_addresses_user_id')
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** Free-text label such as "Home" or "Work". */
  @Column({ type: 'varchar', length: 50, nullable: true })
  label: string | null;

  @Column({ type: 'boolean', default: false })
  isDefault: boolean;

  @Column({ type: 'varchar', length: 100 })
  recipientName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 200 })
  line1: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  line2: string | null;

  @Column({ type: 'varchar', length: 100 })
  city: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  state: string | null;

  @Column({ type: 'varchar', length: 20 })
  postalCode: string;

  /** ISO 3166-1 alpha-2, e.g. "IN", "US". */
  @Column({ type: 'char', length: 2 })
  countryCode: string;

  @ManyToOne('User', (user: User) => user.addresses, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;
}
