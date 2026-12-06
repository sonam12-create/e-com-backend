import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { Order } from '../src/entities/index.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, testRedis, truncateAll } from './helpers/db.js';
import { factory } from './helpers/factory.js';

describe('POST /orders with Idempotency-Key', () => {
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

  async function customerWithCart() {
    const seller = await make.user([RoleName.SELLER]);
    const customer = await make.user();
    await make.address(customer.id);
    const product = await make.product(seller.id, { stock: 10 });
    const addToCart = () =>
      request(app)
        .post('/cart/items')
        .set('Authorization', customer.auth)
        .send({ productId: product.id, quantity: 1 });
    await addToCart();
    const checkout = (key: string, body: object = {}, auth = customer.auth) =>
      request(app)
        .post('/orders')
        .set('Authorization', auth)
        .set('Idempotency-Key', key)
        .send(body);
    return { customer, addToCart, checkout };
  }

  it('replays the original response instead of placing a second order', async () => {
    const { checkout } = await customerWithCart();

    const first = await checkout('order-attempt-1');
    expect(first.status).toBe(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();

    const retry = await checkout('order-attempt-1');
    expect(retry.status).toBe(201);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body).toEqual(first.body);
    expect(await ds.getRepository(Order).count()).toBe(1);
  });

  it('rejects reusing a key with a different body (422)', async () => {
    const { checkout } = await customerWithCart();
    await checkout('order-attempt-2');
    const res = await checkout('order-attempt-2', {
      addressId: '00000000-0000-4000-8000-000000000000',
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('frees the key when the attempt fails, so the client can retry with it', async () => {
    const { addToCart, checkout } = await customerWithCart();
    await checkout('first-try-key'); // empties the cart
    expect((await checkout('second-try-key')).status).toBe(400); // empty cart

    await addToCart();
    const retry = await checkout('second-try-key');
    expect(retry.status).toBe(201);
    expect(retry.headers['idempotent-replayed']).toBeUndefined();
  });

  it('scopes keys to the user', async () => {
    const alice = await customerWithCart();
    const bob = await customerWithCart();
    const a = await alice.checkout('shared-key-123');
    const b = await bob.checkout('shared-key-123');
    expect(b.status).toBe(201);
    expect(b.body.id).not.toBe(a.body.id);
  });

  it('validates the header', async () => {
    const { checkout } = await customerWithCart();
    for (const key of ['short', 'has spaces in it', 'x'.repeat(129)]) {
      const res = await checkout(key);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].path).toBe('headers.idempotency-key');
    }
  });
});
