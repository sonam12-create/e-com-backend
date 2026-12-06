import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOrderShippingAddress1796577964420 implements MigrationInterface {
  name = 'AddOrderShippingAddress1796577964420';

  /**
   * Safe on a table that already has orders: add the columns as nullable, backfill orders
   * placed before addresses existed with explicit placeholders, then enforce NOT NULL.
   */
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "orders"
        ADD "shipping_recipient_name" character varying(100),
        ADD "shipping_phone" character varying(20),
        ADD "shipping_line1" character varying(200),
        ADD "shipping_line2" character varying(200),
        ADD "shipping_city" character varying(100),
        ADD "shipping_state" character varying(100),
        ADD "shipping_postal_code" character varying(20),
        ADD "shipping_country_code" character(2)
    `);
    await queryRunner.query(`
      UPDATE "orders" SET
        "shipping_recipient_name" = 'Not recorded',
        "shipping_line1" = 'Not recorded',
        "shipping_city" = 'Not recorded',
        "shipping_postal_code" = 'N/A',
        "shipping_country_code" = 'ZZ'
      WHERE "shipping_line1" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "orders"
        ALTER COLUMN "shipping_recipient_name" SET NOT NULL,
        ALTER COLUMN "shipping_line1" SET NOT NULL,
        ALTER COLUMN "shipping_city" SET NOT NULL,
        ALTER COLUMN "shipping_postal_code" SET NOT NULL,
        ALTER COLUMN "shipping_country_code" SET NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_country_code"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_postal_code"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_state"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_city"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_line2"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_line1"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_phone"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "shipping_recipient_name"`);
  }
}
