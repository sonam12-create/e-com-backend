/**
 * Proof that checkout is safe under contention (npm run test:race).
 * Requests really run in parallel against one HTTP server and one connection pool.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { createApp } from '../../src/app.js';
import { Cart, CartItem, Order, OrderItem, Product } from '../../src/entities/index.js';
import { RoleName } from '../../src/shared/constants.js';
import { setupTestDb, teardownTestDb, testRedis, truncateAll } from '../helpers/db.js';
import { factory } from '../helpers/factory.js';

describe('checkout under contention', () => {
  let ds: DataSource;
  let server: Server;
  let make: ReturnType<typeof factory>;

  beforeAll(async () => {
    ds = await setupTestDb();
    server = createApp({ dataSource: ds, redis: await testRedis() }).listen(0);
    make = factory(ds);
  });
  beforeEach(truncateAll);
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await teardownTestDb();
  });

  /** A customer with a default address and the given cart, inserted directly for speed. */
  async function shopper(lines: { productId: string; quantity: number }[]) {
    const customer = await make.user([RoleName.CUSTOMER]);
    await make.address(customer.id);
    const cart = await ds.getRepository(Cart).save({ userId: customer.id });
    await ds.getRepository(CartItem).insert(lines.map((line) => ({ ...line, cartId: cart.id })));
    return customer;
  }

  const checkout = (auth: string, key?: string) => {
    const req = request(server).post('/orders').set('Authorization', auth);
    return (key ? req.set('Idempotency-Key', key) : req).send({});
  };

  const stockOf = async (id: string) =>
    (await ds.getRepository(Product).findOneByOrFail({ id })).stock;

  it('sells exactly 10 units to 100 parallel buyers of the last 10', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id, { stock: 10, price: '5.00' });
    const buyers = await Promise.all(
      Array.from({ length: 100 }, () => shopper([{ productId: product.id, quantity: 1 }])),
    );

    const responses = await Promise.all(buyers.map((b) => checkout(b.auth)));
    const statuses = responses.map((r) => r.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.filter((s) => s === 409)).toHaveLength(90);
    expect(
      responses
        .filter((r) => r.status === 409)
        .every((r) => r.body.error.code === 'INSUFFICIENT_STOCK'),
    ).toBe(true);
    expect(await stockOf(product.id)).toBe(0);
    expect(await ds.getRepository(Order).count()).toBe(10);
    expect(await ds.getRepository(OrderItem).sum('quantity')).toBe(10);
    // Losers keep their carts; winners' carts are empty.
    expect(await ds.getRepository(CartItem).count()).toBe(90);
  });

  it('does not deadlock or oversell multi-item carts listed in different orders', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const a = await make.product(seller.id, { stock: 15 });
    const b = await make.product(seller.id, { stock: 15 });
    const buyers = await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        shopper(
          i % 2
            ? [
                { productId: a.id, quantity: 1 },
                { productId: b.id, quantity: 1 },
              ]
            : [
                { productId: b.id, quantity: 1 },
                { productId: a.id, quantity: 1 },
              ],
        ),
      ),
    );

    const statuses = (await Promise.all(buyers.map((u) => checkout(u.auth)))).map((r) => r.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(15);
    expect(statuses.filter((s) => s !== 201 && s !== 409)).toEqual([]); // no 500 / deadlock
    expect(await stockOf(a.id)).toBe(0);
    expect(await stockOf(b.id)).toBe(0);
  });

  it('turns one cart into one order when the same customer double-submits', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id, { stock: 50 });
    const customer = await shopper([{ productId: product.id, quantity: 2 }]);

    const statuses = (
      await Promise.all(Array.from({ length: 5 }, () => checkout(customer.auth)))
    ).map((r) => r.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 400)).toHaveLength(4); // cart already empty
    expect(await stockOf(product.id)).toBe(48);
  });

  it('creates one order for 10 parallel requests sharing an Idempotency-Key', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id, { stock: 50 });
    const customer = await shopper([{ productId: product.id, quantity: 1 }]);

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => checkout(customer.auth, 'same-key-for-all')),
    );

    expect(await ds.getRepository(Order).count()).toBe(1);
    expect(
      responses.filter((r) => r.status === 201 && !r.headers['idempotent-replayed']),
    ).toHaveLength(1);
    for (const res of responses) {
      expect(
        res.status === 201 ||
          (res.status === 409 && res.body.error.code === 'IDEMPOTENCY_IN_PROGRESS'),
      ).toBe(true);
    }

    const replay = await checkout(customer.auth, 'same-key-for-all');
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(await stockOf(product.id)).toBe(49);
  });
});
