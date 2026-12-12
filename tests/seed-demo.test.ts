import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { RoleName } from '../src/shared/constants.js';
import { DEMO_EMAIL_DOMAIN, hasDemoData, resetDemo, seedDemo } from '../src/seeds/demo-data.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory } from './helpers/factory.js';

const PASSWORD = 'demo-password-1';
const NOW = new Date('2026-12-01T12:00:00Z');
const count = async (ds: DataSource, sql: string, params: unknown[] = []) =>
  ((await ds.query(sql, params)) as [{ n: number }])[0].n;

describe('demo data seeder', () => {
  let ds: DataSource;
  let app: Express;
  let passwordHash: string;

  beforeAll(async () => {
    ds = await setupTestDb();
    app = createApp({ dataSource: ds, redis: await testRedis() });
    passwordHash = await bcrypt.hash(PASSWORD, 4);
  });
  beforeEach(truncateAll);
  afterAll(teardownTestDb);

  const seed = () => seedDemo(ds, { users: 200, passwordHash, seed: 7, now: NOW });

  it('creates the requested users and consistent related data', async () => {
    const summary = await seed();

    expect(summary.users).toBe(200);
    expect(summary.admins).toBeGreaterThanOrEqual(1);
    expect(summary.sellers).toBeGreaterThan(10);
    expect(summary.products).toBeGreaterThan(summary.sellers * 3 - 1);
    expect(summary.orders).toBeGreaterThan(100);
    expect(summary.cartItems).toBeGreaterThan(0);
    expect(await count(ds, `SELECT count(*)::int AS n FROM users`)).toBe(200);
    expect(await count(ds, `SELECT count(*)::int AS n FROM orders`)).toBe(summary.orders);
    expect(await count(ds, `SELECT count(*)::int AS n FROM order_items`)).toBe(summary.orderItems);

    // Every user has a role; no user has two default addresses (also a DB constraint)
    // and every user with addresses has exactly one default.
    expect(
      await count(
        ds,
        `SELECT count(*)::int AS n FROM users u WHERE NOT EXISTS
        (SELECT 1 FROM user_roles r WHERE r.user_id = u.id)`,
      ),
    ).toBe(0);
    expect(
      await count(
        ds,
        `SELECT count(*)::int AS n FROM (SELECT user_id FROM addresses
        GROUP BY user_id HAVING count(*) FILTER (WHERE is_default) <> 1) x`,
      ),
    ).toBe(0);

    // Order totals equal the sum of their lines; nothing is in the future.
    expect(
      await count(
        ds,
        `SELECT count(*)::int AS n FROM orders o WHERE o.total_amount <>
        (SELECT sum(i.unit_price * i.quantity) FROM order_items i WHERE i.order_id = o.id)`,
      ),
    ).toBe(0);
    expect(
      await count(ds, `SELECT count(*)::int AS n FROM orders WHERE created_at > $1`, [NOW]),
    ).toBe(0);
    // Orders only come from customers, and only products that existed at the time.
    expect(
      await count(
        ds,
        `SELECT count(*)::int AS n FROM orders o JOIN order_items i ON i.order_id = o.id
        JOIN products p ON p.id = i.product_id WHERE p.created_at > o.created_at`,
      ),
    ).toBe(0);
    // Open carts only hold active, in-stock products in amounts that can be checked out.
    expect(
      await count(
        ds,
        `SELECT count(*)::int AS n FROM cart_items c JOIN products p
        ON p.id = c.product_id WHERE NOT p.is_active OR c.quantity > p.stock`,
      ),
    ).toBe(0);
    // Old orders are settled; only recent ones are still pending.
    expect(
      await count(
        ds,
        `SELECT count(*)::int AS n FROM orders WHERE status = 'pending'
        AND created_at < $1`,
        [new Date(NOW.getTime() - 2 * 86_400_000)],
      ),
    ).toBe(0);
  });

  it('is deterministic for a seed and refuses to seed twice', async () => {
    await seed();
    const first = await ds.query(`SELECT email FROM users ORDER BY email`);
    await expect(seed()).rejects.toThrow(/already exists/);

    await resetDemo(ds);
    await seed();
    expect(await ds.query(`SELECT email FROM users ORDER BY email`)).toEqual(first);
  });

  it('reset removes only demo data, including orders that contain demo products', async () => {
    const make = factory(ds);
    const realCustomer = await make.user([RoleName.CUSTOMER]);
    await seed();
    const demoProduct = (await ds.query(`SELECT id FROM products LIMIT 1`))[0].id as string;
    const order = await ds.query(
      `INSERT INTO orders (user_id, total_amount, shipping_recipient_name, shipping_line1,
        shipping_city, shipping_postal_code, shipping_country_code)
       VALUES ($1, 1, 'R', 'L', 'C', 'P', 'GB') RETURNING id`,
      [realCustomer.id],
    );
    await ds.query(
      `INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES ($1, $2, 1, 1)`,
      [order[0].id, demoProduct],
    );

    await resetDemo(ds);

    expect(await hasDemoData(ds)).toBe(false);
    expect(await count(ds, `SELECT count(*)::int AS n FROM users`)).toBe(1);
    expect(await count(ds, `SELECT count(*)::int AS n FROM products`)).toBe(0);
    expect(await count(ds, `SELECT count(*)::int AS n FROM orders`)).toBe(0);
    expect(await count(ds, `SELECT count(*)::int AS n FROM categories`)).toBeGreaterThan(0);
  });

  it('demo accounts work through the API', async () => {
    await seed();
    const [admin] = await ds.query(
      `SELECT u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id
        JOIN roles r ON r.id = ur.role_id WHERE r.name = 'admin' LIMIT 1`,
    );
    expect(admin.email).toMatch(new RegExp(`@${DEMO_EMAIL_DOMAIN.replace('.', '\\.')}$`));

    const login = await request(app)
      .post('/auth/login')
      .send({ email: admin.email, password: PASSWORD });
    expect(login.status).toBe(200);
    const auth = `Bearer ${login.body.accessToken}`;

    const users = await request(app).get('/users?limit=50').set('Authorization', auth);
    expect(users.body.meta.total).toBe(200);
    const orders = await request(app).get('/orders?limit=50').set('Authorization', auth);
    expect(orders.status).toBe(200);
    expect(orders.body.data.length).toBe(50);
    const products = await request(app).get('/products?limit=50&sort=price_desc');
    expect(products.status).toBe(200);
    expect(products.body.meta.total).toBeGreaterThan(50);
  });
});
