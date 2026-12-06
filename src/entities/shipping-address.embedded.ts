import { Column } from 'typeorm';

/**
 * Copy of the delivery address taken at checkout (embedded into `orders` with a
 * `shipping_` column prefix). Editing or deleting a saved address never changes past orders.
 */
export class ShippingAddress {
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

  @Column({ type: 'char', length: 2 })
  countryCode: string;
}
