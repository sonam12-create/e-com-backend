import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { CartItem, Product } from '../src/entities/index.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory, UNKNOWN_ID } from './helpers/factory.js';

describe('orders', () => {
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

  const stockOf = async (id: string) =>
    (await ds.getRepository(Product).findOneByOrFail({ id })).stock;

  /** A customer with a default address and a cart holding 2 x mug (9.99) + 1 x pen (0.50). */
  async function scenario() {
    const seller = await make.user([RoleName.SELLER]);
    const customer = await make.user();
    await make.address(customer.id, { city: 'Pune' });
    const mug = await make.product(seller.id, { name: 'Mug', price: '9.99', stock: 5 });
    const pen = await make.product(seller.id, { name: 'Pen', price: '0.50', stock: 5 });
    for (const [product, quantity] of [
      [mug, 2],
      [pen, 1],
    ] as const) {
      await request(app)
        .post('/cart/items')
        .set('Authorization', customer.auth)
        .send({ productId: product.id, quantity });
    }
    const checkout = () =>
      request(app).post('/orders').set('Authorization', customer.auth).send({});
    return { seller, customer, mug, pen, checkout };
  }

  describe('POST /orders (checkout)', () => {
    it('creates the order with price and address snapshots, decrements stock, clears the cart', async () => {
      const { customer, mug, pen, checkout } = await scenario();

      const res = await checkout();
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        userId: customer.id,
        status: 'pending',
        totalAmount: '20.48',
        shippingAddress: { city: 'Pune', countryCode: 'IN' },
      });
      expect(res.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            productId: mug.id,
            quantity: 2,
            unitPrice: '9.99',
            lineTotal: '19.98',
          }),
          expect.objectContaining({ productId: pen.id, quantity: 1, unitPrice: '0.50' }),
        ]),
      );
      expect(await stockOf(mug.id)).toBe(3);
      expect(await stockOf(pen.id)).toBe(4);
      expect(await ds.getRepository(CartItem).count()).toBe(0);

      // Later price changes do not rewrite the order.
      await ds.getRepository(Product).update(mug.id, { price: '99.00' });
      const again = await request(app)
        .get(`/orders/${res.body.id}`)
        .set('Authorization', customer.auth);
      expect(again.body.totalAmount).toBe('20.48');
    });

    it('rolls everything back with 409 when any line is out of stock', async () => {
      const { mug, pen, checkout } = await scenario();
      await ds.getRepository(Product).update(pen.id, { stock: 0 });

      const res = await checkout();
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(await stockOf(mug.id)).toBe(5); // the mug decrement was rolled back
      expect(await ds.getRepository(CartItem).count()).toBe(2);
    });

    it('rejects an empty cart, a missing address and someone else’s address', async () => {
      const customer = await make.user();
      const other = await make.user();
      const otherAddress = await make.address(other.id);
      const post = (body: object) =>
        request(app).post('/orders').set('Authorization', customer.auth).send(body);

      expect((await post({})).status).toBe(400); // no address at all
      await make.address(customer.id);
      expect((await post({})).status).toBe(400); // empty cart
      expect((await post({ addressId: otherAddress.id })).status).toBe(404);
      expect((await post({ totalAmount: '0.01' })).status).toBe(400);
    });

    it('is customer-only', async () => {
      const seller = await make.user([RoleName.SELLER]);
      expect((await request(app).post('/orders').send({})).status).toBe(401);
      expect(
        (await request(app).post('/orders').set('Authorization', seller.auth).send({})).status,
      ).toBe(403);
    });
  });

  describe('GET /orders', () => {
    it('shows customers only their own orders and admins all of them', async () => {
      const { customer, checkout } = await scenario();
      const order = (await checkout()).body;
      const stranger = await make.user();
      const admin = await make.user([RoleName.ADMIN]);

      const mine = await request(app).get('/orders').set('Authorization', customer.auth);
      expect(mine.body.meta.total).toBe(1);
      const theirs = await request(app).get('/orders').set('Authorization', stranger.auth);
      expect(theirs.body).toEqual({ data: [], meta: { page: 1, limit: 20, total: 0 } });
      const all = await request(app).get('/orders?status=pending').set('Authorization', admin.auth);
      expect(all.body.meta.total).toBe(1);

      expect(
        (await request(app).get(`/orders/${order.id}`).set('Authorization', stranger.auth)).status,
      ).toBe(404);
      expect(
        (await request(app).get(`/orders/${order.id}`).set('Authorization', admin.auth)).status,
      ).toBe(200);
      expect(
        (await request(app).get(`/orders/${UNKNOWN_ID}`).set('Authorization', admin.auth)).status,
      ).toBe(404);
      expect((await request(app).get('/orders')).status).toBe(401);
    });
  });

  describe('GET /orders/selling', () => {
    it("lists orders containing the seller's products, newest first, with status filter and paging", async () => {
      const { seller, customer, checkout } = await scenario();
      const first = (await checkout()).body;

      // A second order mixing this seller's mug with another seller's product.
      const other = await make.user([RoleName.SELLER]);
      const lamp = await make.product(other.id, { name: 'Lamp', price: '5.00' });
      for (const productId of [first.items[0].productId, lamp.id]) {
        await request(app)
          .post('/cart/items')
          .set('Authorization', customer.auth)
          .send({ productId, quantity: 1 });
      }
      const second = (await checkout()).body;
      await request(app)
        .patch(`/orders/${second.id}/status`)
        .set('Authorization', seller.auth)
        .send({ status: 'paid' });

      // An order with only the other seller's product: not this seller's business.
      await request(app)
        .post('/cart/items')
        .set('Authorization', customer.auth)
        .send({ productId: lamp.id, quantity: 1 });
      const third = (await checkout()).body;

      const mine = await request(app).get('/orders/selling').set('Authorization', seller.auth);
      expect(mine.status).toBe(200);
      expect(mine.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
      expect(mine.body.data.map((o: { id: string }) => o.id)).toEqual([second.id, first.id]);
      // Same shape as GET /orders/:id, all lines included.
      expect(mine.body.data[0].items).toHaveLength(2);

      const paid = await request(app)
        .get('/orders/selling?status=paid')
        .set('Authorization', seller.auth);
      expect(paid.body.data.map((o: { id: string }) => o.id)).toEqual([second.id]);

      const page2 = await request(app)
        .get('/orders/selling?limit=1&page=2')
        .set('Authorization', seller.auth);
      expect(page2.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
      expect(page2.body.data.map((o: { id: string }) => o.id)).toEqual([first.id]);

      const theirs = await request(app).get('/orders/selling').set('Authorization', other.auth);
      expect(theirs.body.data.map((o: { id: string }) => o.id).sort()).toEqual(
        [second.id, third.id].sort(),
      );
    });

    it('keeps orders of deleted products and is for sellers only', async () => {
      const { seller, customer, mug, checkout } = await scenario();
      const order = (await checkout()).body;
      await ds.getRepository(Product).softDelete(mug.id);
      await ds.getRepository(Product).softDelete({ sellerId: seller.id });

      const mine = await request(app).get('/orders/selling').set('Authorization', seller.auth);
      expect(mine.body.data.map((o: { id: string }) => o.id)).toEqual([order.id]);

      const admin = await make.user([RoleName.ADMIN]);
      for (const auth of [customer.auth, admin.auth]) {
        expect((await request(app).get('/orders/selling').set('Authorization', auth)).status).toBe(
          403,
        );
      }
      expect((await request(app).get('/orders/selling')).status).toBe(401);
      expect(
        (await request(app).get('/orders/selling?status=lost').set('Authorization', seller.auth))
          .status,
      ).toBe(400);
    });
  });

  describe('PATCH /orders/:id/status', () => {
    it('lets the selling seller move the order forward only', async () => {
      const { seller, checkout } = await scenario();
      const order = (await checkout()).body;
      const patch = (status: string) =>
        request(app)
          .patch(`/orders/${order.id}/status`)
          .set('Authorization', seller.auth)
          .send({ status });

      expect((await patch('shipped')).status).toBe(409); // pending -> shipped skips paid
      expect((await patch('paid')).body.status).toBe('paid');
      expect((await patch('paid')).status).toBe(409);
      expect((await patch('shipped')).body.status).toBe('shipped');
      expect((await patch('delivered')).body.status).toBe('delivered');
      expect((await patch('cancelled')).status).toBe(400); // cancelling has its own endpoint
    });

    it('is 404 for sellers without products in the order and 403 for customers', async () => {
      const { customer, checkout } = await scenario();
      const order = (await checkout()).body;
      const otherSeller = await make.user([RoleName.SELLER]);
      const send = (auth: string) =>
        request(app)
          .patch(`/orders/${order.id}/status`)
          .set('Authorization', auth)
          .send({ status: 'paid' });

      expect((await send(otherSeller.auth)).status).toBe(404);
      expect((await send(customer.auth)).status).toBe(403);
      const admin = await make.user([RoleName.ADMIN]);
      expect((await send(admin.auth)).status).toBe(200);
    });
  });

  describe('POST /orders/:id/cancel', () => {
    it('cancels once, restocks every item, and blocks cancelling shipped orders', async () => {
      const { customer, seller, mug, pen, checkout } = await scenario();
      const order = (await checkout()).body;
      const cancel = () =>
        request(app).post(`/orders/${order.id}/cancel`).set('Authorization', customer.auth);

      const res = await cancel();
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('cancelled');
      expect(await stockOf(mug.id)).toBe(5);
      expect(await stockOf(pen.id)).toBe(5);

      expect((await cancel()).status).toBe(409); // no double restock
      expect(await stockOf(mug.id)).toBe(5);

      // A shipped order cannot be cancelled.
      for (const [product, quantity] of [[mug, 1]] as const) {
        await request(app)
          .post('/cart/items')
          .set('Authorization', customer.auth)
          .send({ productId: product.id, quantity });
      }
      const second = (await checkout()).body;
      for (const status of ['paid', 'shipped']) {
        await request(app)
          .patch(`/orders/${second.id}/status`)
          .set('Authorization', seller.auth)
          .send({ status });
      }
      expect(
        (await request(app).post(`/orders/${second.id}/cancel`).set('Authorization', customer.auth))
          .status,
      ).toBe(409);
    });

    it("forbids the seller from cancelling and hides other customers' orders", async () => {
      const { seller, checkout } = await scenario();
      const order = (await checkout()).body;
      const stranger = await make.user();
      expect(
        (await request(app).post(`/orders/${order.id}/cancel`).set('Authorization', seller.auth))
          .status,
      ).toBe(403);
      expect(
        (await request(app).post(`/orders/${order.id}/cancel`).set('Authorization', stranger.auth))
          .status,
      ).toBe(404);
    });
  });
});
