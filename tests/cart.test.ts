import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory, UNKNOWN_ID } from './helpers/factory.js';

describe('cart', () => {
  let ds: DataSource;
  let app: Express;
  let make: ReturnType<typeof factory>;

  beforeAll(async () => {
    ds = await setupTestDb();
    app = createApp({ dataSource: ds, redis: await testRedis() });
    make = factory(ds);
  });
  beforeEach(truncateAll);
  afterAll(teardownTestDb);

  const add = (auth: string, body: object) =>
    request(app).post('/cart/items').set('Authorization', auth).send(body);

  it('starts empty, adds and merges lines, and computes totals server-side', async () => {
    const customer = await make.user();
    const seller = await make.user([RoleName.SELLER]);
    const mug = await make.product(seller.id, { name: 'Mug', price: '9.99', stock: 10 });
    const pen = await make.product(seller.id, { name: 'Pen', price: '0.10', stock: 10 });

    const empty = await request(app).get('/cart').set('Authorization', customer.auth);
    expect(empty.body).toMatchObject({ items: [], itemCount: 0, subtotal: '0.00' });

    await add(customer.auth, { productId: mug.id, quantity: 2 });
    await add(customer.auth, { productId: pen.id, quantity: 3 });
    const merged = await add(customer.auth, { productId: mug.id, quantity: 1 });

    expect(merged.status).toBe(201);
    expect(merged.body.items).toHaveLength(2);
    expect(merged.body.items[0]).toMatchObject({
      name: 'Mug',
      quantity: 3,
      unitPrice: '9.99',
      lineTotal: '29.97',
    });
    // 29.97 + 0.30 with no floating-point drift
    expect(merged.body).toMatchObject({ itemCount: 6, subtotal: '30.27' });
  });

  it('updates, removes and clears lines', async () => {
    const customer = await make.user();
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id, { stock: 10 });
    const line = (await add(customer.auth, { productId: product.id })).body.items[0];

    const updated = await request(app)
      .patch(`/cart/items/${line.id}`)
      .set('Authorization', customer.auth)
      .send({ quantity: 5 });
    expect(updated.body.items[0].quantity).toBe(5);

    expect(
      (await request(app).delete(`/cart/items/${line.id}`).set('Authorization', customer.auth))
        .status,
    ).toBe(204);
    await add(customer.auth, { productId: product.id });
    expect((await request(app).delete('/cart').set('Authorization', customer.auth)).status).toBe(
      204,
    );
    expect(
      (await request(app).get('/cart').set('Authorization', customer.auth)).body.items,
    ).toEqual([]);
  });

  it('refuses more than the available stock (409) and unknown or inactive products (404)', async () => {
    const customer = await make.user();
    const seller = await make.user([RoleName.SELLER]);
    const scarce = await make.product(seller.id, { stock: 2 });
    const inactive = await make.product(seller.id, { isActive: false });

    expect((await add(customer.auth, { productId: scarce.id, quantity: 3 })).status).toBe(409);
    await add(customer.auth, { productId: scarce.id, quantity: 2 });
    expect((await add(customer.auth, { productId: scarce.id, quantity: 1 })).status).toBe(409);
    expect((await add(customer.auth, { productId: inactive.id })).status).toBe(404);
    expect((await add(customer.auth, { productId: UNKNOWN_ID })).status).toBe(404);
  });

  it('never accepts a client price and validates quantity', async () => {
    const customer = await make.user();
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id);
    expect((await add(customer.auth, { productId: product.id, price: '0.01' })).status).toBe(400);
    expect((await add(customer.auth, { productId: product.id, quantity: 0 })).status).toBe(400);
    expect((await add(customer.auth, { productId: product.id, quantity: 100 })).status).toBe(400);
  });

  it("cannot touch another customer's cart lines (404)", async () => {
    const alice = await make.user();
    const bob = await make.user();
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id);
    const line = (await add(alice.auth, { productId: product.id })).body.items[0];

    expect(
      (
        await request(app)
          .patch(`/cart/items/${line.id}`)
          .set('Authorization', bob.auth)
          .send({ quantity: 2 })
      ).status,
    ).toBe(404);
    expect(
      (await request(app).delete(`/cart/items/${line.id}`).set('Authorization', bob.auth)).status,
    ).toBe(404);
  });

  it('is customer-only (401 / 403)', async () => {
    const sellerOnly = await make.user([RoleName.SELLER]);
    expect((await request(app).get('/cart')).status).toBe(401);
    expect((await request(app).get('/cart').set('Authorization', sellerOnly.auth)).status).toBe(
      403,
    );
  });
});
