import { Faker, en } from '@faker-js/faker';
import type { DataSource, EntityManager, ObjectLiteral, EntityTarget } from 'typeorm';
import {
  Address,
  Cart,
  CartItem,
  Category,
  Order,
  OrderItem,
  Product,
  Role,
  User,
  UserRole,
} from '../entities/index.js';
import { OrderStatus, RoleName } from '../shared/constants.js';
import { fromCents, toCents } from '../shared/money.js';

/**
 * Bulk demo data for UI development: users with roles, addresses, sellers' products, a year
 * of order history and open carts. Deterministic for a given `seed`, and fully removable:
 * every demo account uses the DEMO_EMAIL_DOMAIN.
 */
export const DEMO_EMAIL_DOMAIN = 'demo.example.com';

export interface DemoSeedOptions {
  /** Number of demo users to create. */
  users: number;
  /** bcrypt hash shared by every demo account (hashing 1000 passwords would take minutes). */
  passwordHash: string;
  /** Random seed: the same seed produces the same data. */
  seed?: number;
  /** "Now" for the generated timeline (tests pin it). */
  now?: Date;
}

export interface DemoSeedSummary {
  users: number;
  admins: number;
  sellers: number;
  customers: number;
  inactive: number;
  addresses: number;
  categories: number;
  products: number;
  orders: number;
  orderItems: number;
  cartItems: number;
}

/** Categories added on top of the base seed's (created if missing, never deleted). */
const DEMO_CATEGORIES = [
  'Clothing',
  'Shoes',
  'Sports & Outdoors',
  'Toys & Games',
  'Beauty',
  'Garden',
  'Grocery',
  'Office Supplies',
  'Pet Supplies',
  'Music',
  'Health',
  'Automotive',
];

const COUNTRIES = ['IN', 'US', 'GB', 'DE', 'CA', 'AU', 'FR', 'NL'];
const ADDRESS_LABELS = ['Home', 'Work', 'Parents', 'Office', null];
const DAY = 24 * 60 * 60 * 1000;
const CHUNK = 500;

const slugOf = (value: string) =>
  value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

interface DemoUser {
  id: string;
  roles: RoleName[];
  isActive: boolean;
  createdAt: Date;
  name: string;
}

interface DemoProduct {
  id: string;
  price: string;
  stock: number;
  isActive: boolean;
  createdAt: Date;
}

export async function hasDemoData(ds: DataSource): Promise<boolean> {
  const [{ count }] = (await ds.query(
    `SELECT count(*)::int AS count FROM users WHERE email LIKE $1`,
    [`%@${DEMO_EMAIL_DOMAIN}`],
  )) as [{ count: number }];
  return count > 0;
}

/**
 * Removes every demo account and what hangs off it: their products (and any order or cart
 * line containing those products, including orders placed by non-demo users), their orders,
 * addresses, carts, roles and sessions. Categories are kept.
 */
export async function resetDemo(ds: DataSource): Promise<void> {
  const pattern = `%@${DEMO_EMAIL_DOMAIN}`;
  await ds.transaction(async (manager) => {
    const demoUsers = `SELECT id FROM users WHERE email LIKE $1`;
    const demoProducts = `SELECT id FROM products WHERE seller_id IN (${demoUsers})`;
    // order_items cascade with their order; cart_items cascade with their product or cart.
    await manager.query(
      `DELETE FROM orders WHERE user_id IN (${demoUsers})
          OR id IN (SELECT order_id FROM order_items WHERE product_id IN (${demoProducts}))`,
      [pattern],
    );
    await manager.query(`DELETE FROM products WHERE seller_id IN (${demoUsers})`, [pattern]);
    await manager.query(`DELETE FROM users WHERE email LIKE $1`, [pattern]);
  });
}

export async function seedDemo(ds: DataSource, options: DemoSeedOptions): Promise<DemoSeedSummary> {
  if (await hasDemoData(ds)) {
    throw new Error('Demo data already exists: run with --reset to replace it');
  }
  const f = new Faker({ locale: [en] });
  f.seed(options.seed ?? 2026);
  const now = options.now ?? new Date();
  const between = (from: Date, to: Date) =>
    new Date(f.number.int({ min: from.getTime(), max: Math.max(from.getTime(), to.getTime()) }));

  return ds.transaction(async (manager) => {
    const roles = await manager.getRepository(Role).find();
    const roleId = new Map(roles.map((r) => [r.name, r.id]));

    // ---- Categories (upsert by slug, then use all of them)
    await manager.getRepository(Category).upsert(
      DEMO_CATEGORIES.map((name) => ({ name, slug: slugOf(name) })),
      ['slug'],
    );
    const categories = await manager.getRepository(Category).find();

    // ---- Users and roles
    const admins = Math.max(1, Math.round(options.users * 0.005));
    const sellers = Math.round(options.users * 0.12);
    const users: DemoUser[] = [];
    const userRows: Partial<User>[] = [];
    for (let i = 0; i < options.users; i++) {
      const first = f.person.firstName();
      const last = f.person.lastName();
      const roles: RoleName[] =
        i < admins
          ? [RoleName.ADMIN]
          : i < admins + sellers
            ? f.datatype.boolean()
              ? [RoleName.CUSTOMER, RoleName.SELLER]
              : [RoleName.SELLER]
            : [RoleName.CUSTOMER];
      const user: DemoUser = {
        id: f.string.uuid(),
        roles,
        isActive: roles.includes(RoleName.ADMIN) || f.number.float() > 0.03,
        createdAt: between(new Date(now.getTime() - 730 * DAY), new Date(now.getTime() - 30 * DAY)),
        name: `${first} ${last}`,
      };
      users.push(user);
      userRows.push({
        id: user.id,
        email: `${slugOf(first)}.${slugOf(last)}.${i + 1}@${DEMO_EMAIL_DOMAIN}`.replace(/-/g, ''),
        passwordHash: options.passwordHash,
        name: user.name,
        isActive: user.isActive,
        createdAt: user.createdAt,
        updatedAt: user.createdAt,
      });
    }
    await insertChunks(manager, User, userRows);
    await insertChunks(
      manager,
      UserRole,
      users.flatMap((u) => u.roles.map((r) => ({ userId: u.id, roleId: roleId.get(r)! }))),
    );

    // ---- Addresses: most customers have 1 to 3, the first one is the default
    const addressesByUser = new Map<
      string,
      Omit<Address, 'user' | 'id' | 'createdAt' | 'updatedAt'>[]
    >();
    const addressRows: Partial<Address>[] = [];
    for (const user of users) {
      if (!user.roles.includes(RoleName.CUSTOMER) || f.number.float() < 0.08) continue;
      const list = Array.from({ length: f.number.int({ min: 1, max: 3 }) }, (_, n) => ({
        userId: user.id,
        label: n === 0 ? 'Home' : f.helpers.arrayElement(ADDRESS_LABELS),
        isDefault: n === 0,
        recipientName: n === 0 || f.datatype.boolean() ? user.name : f.person.fullName(),
        phone: f.datatype.boolean(0.8) ? f.phone.number({ style: 'international' }) : null,
        line1: f.location.streetAddress(),
        line2: f.datatype.boolean(0.25) ? f.location.secondaryAddress() : null,
        city: f.location.city(),
        state: f.datatype.boolean(0.6) ? f.location.state() : null,
        postalCode: f.location.zipCode(),
        countryCode: f.helpers.arrayElement(COUNTRIES),
      }));
      addressesByUser.set(user.id, list);
      addressRows.push(
        ...list.map((a) => ({ ...a, createdAt: user.createdAt, updatedAt: user.createdAt })),
      );
    }
    await insertChunks(manager, Address, addressRows);

    // ---- Products: 3 to 25 per seller, a few out of stock or inactive
    const products: DemoProduct[] = [];
    const productRows: Partial<Product>[] = [];
    for (const seller of users.filter((u) => u.roles.includes(RoleName.SELLER))) {
      for (let n = f.number.int({ min: 3, max: 25 }); n > 0; n--) {
        const product: DemoProduct = {
          id: f.string.uuid(),
          price: f.commerce.price({ min: 3, max: 800 }),
          stock: f.number.float() < 0.1 ? 0 : f.number.int({ min: 1, max: 300 }),
          isActive: f.number.float() > 0.06,
          createdAt: between(seller.createdAt, now),
        };
        products.push(product);
        productRows.push({
          id: product.id,
          sellerId: seller.id,
          categoryId: f.helpers.arrayElement(categories).id,
          name: f.commerce.productName(),
          description: f.commerce.productDescription(),
          price: product.price,
          stock: product.stock,
          isActive: product.isActive,
          createdAt: product.createdAt,
          updatedAt: product.createdAt,
        });
      }
    }
    await insertChunks(manager, Product, productRows);

    // Products a customer could have bought at a given date (oldest first).
    const sellable = products.filter((p) => p.isActive).sort((a, b) => +a.createdAt - +b.createdAt);
    const availableAt = (date: Date) => {
      const upTo = sellable.findIndex((p) => p.createdAt > date);
      const pool = upTo === -1 ? sellable : sellable.slice(0, upTo);
      return pool.length >= 5 ? pool : sellable;
    };

    // ---- Orders: up to a year of history; status follows the order's age
    const statusFor = (ageDays: number): OrderStatus =>
      ageDays < 2
        ? f.helpers.weightedArrayElement([
            { weight: 55, value: OrderStatus.PENDING },
            { weight: 35, value: OrderStatus.PAID },
            { weight: 10, value: OrderStatus.CANCELLED },
          ])
        : ageDays < 8
          ? f.helpers.weightedArrayElement([
              { weight: 25, value: OrderStatus.PAID },
              { weight: 60, value: OrderStatus.SHIPPED },
              { weight: 15, value: OrderStatus.CANCELLED },
            ])
          : f.helpers.weightedArrayElement([
              { weight: 88, value: OrderStatus.DELIVERED },
              { weight: 12, value: OrderStatus.CANCELLED },
            ]);

    const orderRows: Partial<Order>[] = [];
    const itemRows: Partial<OrderItem>[] = [];
    if (sellable.length > 0) {
      for (const user of users) {
        const addresses = addressesByUser.get(user.id);
        if (!addresses || f.number.float() < 0.25) continue;
        const firstOrder = new Date(Math.max(user.createdAt.getTime(), now.getTime() - 365 * DAY));
        for (let n = f.number.int({ min: 1, max: 8 }); n > 0; n--) {
          const placedAt = between(firstOrder, now);
          const orderId = f.string.uuid();
          const lines = f.helpers.arrayElements(availableAt(placedAt), { min: 1, max: 4 });
          let totalCents = 0;
          for (const product of lines) {
            const quantity = f.helpers.weightedArrayElement([
              { weight: 70, value: 1 },
              { weight: 20, value: 2 },
              { weight: 10, value: 3 },
            ]);
            // Some older orders were placed at a different price: the snapshot keeps it.
            const priceCents =
              now.getTime() - placedAt.getTime() > 90 * DAY && f.number.float() < 0.2
                ? Math.round(toCents(product.price) * f.helpers.arrayElement([0.9, 1.1]))
                : toCents(product.price);
            totalCents += priceCents * quantity;
            itemRows.push({
              orderId,
              productId: product.id,
              quantity,
              unitPrice: fromCents(priceCents),
              createdAt: placedAt,
              updatedAt: placedAt,
            });
          }
          const address = f.helpers.arrayElement(addresses);
          orderRows.push({
            id: orderId,
            userId: user.id,
            status: statusFor((now.getTime() - placedAt.getTime()) / DAY),
            totalAmount: fromCents(totalCents),
            shippingAddress: {
              recipientName: address.recipientName,
              phone: address.phone,
              line1: address.line1,
              line2: address.line2,
              city: address.city,
              state: address.state,
              postalCode: address.postalCode,
              countryCode: address.countryCode,
            },
            createdAt: placedAt,
            updatedAt: placedAt,
          });
        }
      }
    }
    await insertChunks(manager, Order, orderRows);
    await insertChunks(manager, OrderItem, itemRows);

    // ---- Open carts for about 30 % of active customers (in-stock products only)
    const inStock = sellable.filter((p) => p.stock >= 3);
    const cartRows: Partial<Cart>[] = [];
    const cartItemRows: Partial<CartItem>[] = [];
    for (const user of users) {
      if (!user.isActive || !user.roles.includes(RoleName.CUSTOMER) || f.number.float() > 0.3) {
        continue;
      }
      if (inStock.length === 0) break;
      const cartId = f.string.uuid();
      cartRows.push({ id: cartId, userId: user.id });
      for (const product of f.helpers.arrayElements(inStock, { min: 1, max: 4 })) {
        cartItemRows.push({
          cartId,
          productId: product.id,
          quantity: f.number.int({ min: 1, max: 3 }),
        });
      }
    }
    await insertChunks(manager, Cart, cartRows);
    await insertChunks(manager, CartItem, cartItemRows);

    return {
      users: users.length,
      admins: users.filter((u) => u.roles.includes(RoleName.ADMIN)).length,
      sellers: users.filter((u) => u.roles.includes(RoleName.SELLER)).length,
      customers: users.filter((u) => u.roles.includes(RoleName.CUSTOMER)).length,
      inactive: users.filter((u) => !u.isActive).length,
      addresses: addressRows.length,
      categories: categories.length,
      products: productRows.length,
      orders: orderRows.length,
      orderItems: itemRows.length,
      cartItems: cartItemRows.length,
    };
  });
}

/** Multi-row INSERTs in chunks (keeps each statement well under Postgres' parameter limit). */
async function insertChunks<T extends ObjectLiteral>(
  manager: EntityManager,
  entity: EntityTarget<T>,
  rows: Partial<T>[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) {
    // TypeORM's insert typing does not accept embedded partials; rows are built to match.
    await manager.insert(entity, rows.slice(i, i + CHUNK) as never);
  }
}
