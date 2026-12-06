import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { CartItem, Product } from '../src/entities/index.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory, UNKNOWN_ID } from './helpers/factory.js';

describe('products', () => {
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

  describe('GET /products (public)', () => {
    it('filters by category, price and search, sorts, and hides inactive products', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const books = await make.category({ name: 'Books', slug: 'books' });
      const audio = await make.category({ name: 'Audio', slug: 'audio' });
      await make.product(seller.id, { categoryId: books.id, name: 'Cheap Book', price: '5.00' });
      await make.product(seller.id, { categoryId: books.id, name: 'Rare Book', price: '120.00' });
      await make.product(seller.id, { categoryId: audio.id, name: 'Headphones', price: '60.00' });
      await make.product(seller.id, { categoryId: audio.id, name: 'Hidden', isActive: false });

      const names = async (qs: string) =>
        (await request(app).get(`/products?${qs}`)).body.data.map((p: { name: string }) => p.name);

      expect(await names('sort=price_asc')).toEqual(['Cheap Book', 'Headphones', 'Rare Book']);
      expect(await names(`categoryId=${books.id}&sort=price_desc`)).toEqual([
        'Rare Book',
        'Cheap Book',
      ]);
      expect(await names('minPrice=10&maxPrice=100')).toEqual(['Headphones']);
      expect(await names('search=book&sort=name')).toEqual(['Cheap Book', 'Rare Book']);
      // LIKE wildcards in the search term are matched literally.
      expect(await names('search=%25')).toEqual([]);

      const page = await request(app).get('/products?limit=2&page=2&sort=name');
      expect(page.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
      expect(page.body.data[0]).toMatchObject({ price: expect.stringMatching(/^\d+\.\d{2}$/) });
    });

    it('rejects invalid filters', async () => {
      for (const qs of [
        'minPrice=-1',
        'minPrice=50&maxPrice=10',
        'sort=random',
        'categoryId=abc',
        'limit=500',
      ]) {
        expect((await request(app).get(`/products?${qs}`)).status).toBe(400);
      }
    });
  });

  describe('GET /products/:id', () => {
    it('shows inactive products only to their seller and admins', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const otherSeller = await make.user([RoleName.SELLER]);
      const admin = await make.user([RoleName.ADMIN]);
      const hidden = await make.product(seller.id, { isActive: false });

      expect((await request(app).get(`/products/${hidden.id}`)).status).toBe(404);
      expect(
        (await request(app).get(`/products/${hidden.id}`).set('Authorization', otherSeller.auth))
          .status,
      ).toBe(404);
      expect(
        (await request(app).get(`/products/${hidden.id}`).set('Authorization', seller.auth)).status,
      ).toBe(200);
      expect(
        (await request(app).get(`/products/${hidden.id}`).set('Authorization', admin.auth)).status,
      ).toBe(200);
      expect(
        (await request(app).get(`/products/${hidden.id}`).set('Authorization', 'Bearer junk'))
          .status,
      ).toBe(401);
      expect((await request(app).get(`/products/${UNKNOWN_ID}`)).status).toBe(404);
    });
  });

  describe('POST /products', () => {
    it('lets a seller create a product they own, ignoring nothing silently', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const category = await make.category();

      const res = await request(app)
        .post('/products')
        .set('Authorization', seller.auth)
        .send({ categoryId: category.id, name: 'Lamp', price: 19.9, stock: 3 });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Lamp',
        price: '19.90',
        stock: 3,
        sellerId: seller.id,
      });

      // Clients cannot choose the seller.
      const spoof = await request(app).post('/products').set('Authorization', seller.auth).send({
        categoryId: category.id,
        name: 'Lamp',
        price: '1',
        stock: 1,
        sellerId: UNKNOWN_ID,
      });
      expect(spoof.status).toBe(400);
    });

    it('validates price, stock and category', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const category = await make.category();
      const post = (body: object) =>
        request(app)
          .post('/products')
          .set('Authorization', seller.auth)
          .send({ categoryId: category.id, name: 'X', price: '1.00', stock: 1, ...body });

      expect((await post({ price: '-1' })).status).toBe(400);
      expect((await post({ price: '1.999' })).status).toBe(400);
      expect((await post({ stock: -1 })).status).toBe(400);
      expect((await post({ stock: 1.5 })).status).toBe(400);
      const unknownCategory = await post({ categoryId: UNKNOWN_ID });
      expect(unknownCategory.status).toBe(400);
      expect(unknownCategory.body.error.details[0].path).toBe('body.categoryId');
    });

    it('is 401 anonymously and 403 for customers and admins (sellers only)', async () => {
      const customer = await make.user([RoleName.CUSTOMER]);
      const admin = await make.user([RoleName.ADMIN]);
      expect((await request(app).post('/products').send({})).status).toBe(401);
      expect(
        (await request(app).post('/products').set('Authorization', customer.auth).send({})).status,
      ).toBe(403);
      expect(
        (await request(app).post('/products').set('Authorization', admin.auth).send({})).status,
      ).toBe(403);
    });
  });

  describe('PATCH / DELETE /products/:id', () => {
    it('lets the owner update (bumping the version) and soft-delete', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const product = await make.product(seller.id);

      const updated = await request(app)
        .patch(`/products/${product.id}`)
        .set('Authorization', seller.auth)
        .send({ price: '12.50', stock: 4 });
      expect(updated.status).toBe(200);
      expect(updated.body).toMatchObject({ price: '12.50', stock: 4 });
      expect((await ds.getRepository(Product).findOneByOrFail({ id: product.id })).version).toBe(2);

      expect(
        (await request(app).delete(`/products/${product.id}`).set('Authorization', seller.auth))
          .status,
      ).toBe(204);
      expect((await request(app).get(`/products/${product.id}`)).status).toBe(404);
      const row = await ds
        .getRepository(Product)
        .findOne({ where: { id: product.id }, withDeleted: true });
      expect(row?.deletedAt).not.toBeNull();
    });

    it("forbids changing another seller's product but allows admins", async () => {
      const owner = await make.user([RoleName.SELLER]);
      const intruder = await make.user([RoleName.SELLER]);
      const admin = await make.user([RoleName.ADMIN]);
      const product = await make.product(owner.id);

      const patch = (auth: string) =>
        request(app).patch(`/products/${product.id}`).set('Authorization', auth).send({ stock: 1 });
      expect((await patch(intruder.auth)).status).toBe(403);
      expect(
        (await request(app).delete(`/products/${product.id}`).set('Authorization', intruder.auth))
          .status,
      ).toBe(403);
      expect((await patch(admin.auth)).status).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/products/${UNKNOWN_ID}`)
            .set('Authorization', admin.auth)
            .send({ stock: 1 })
        ).status,
      ).toBe(404);
    });

    it('removes a deleted product from every cart', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const customer = await make.user();
      const product = await make.product(seller.id);
      await request(app)
        .post('/cart/items')
        .set('Authorization', customer.auth)
        .send({ productId: product.id });

      await request(app).delete(`/products/${product.id}`).set('Authorization', seller.auth);
      expect(await ds.getRepository(CartItem).countBy({ productId: product.id })).toBe(0);
    });

    it('is 401 anonymously and 403 for customers on update and delete', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const customer = await make.user([RoleName.CUSTOMER]);
      const product = await make.product(seller.id);
      expect((await request(app).patch(`/products/${product.id}`).send({ stock: 1 })).status).toBe(
        401,
      );
      expect((await request(app).delete(`/products/${product.id}`)).status).toBe(401);
      const patch = await request(app)
        .patch(`/products/${product.id}`)
        .set('Authorization', customer.auth)
        .send({ stock: 1 });
      expect(patch.status).toBe(403);
      const del = await request(app)
        .delete(`/products/${product.id}`)
        .set('Authorization', customer.auth);
      expect(del.status).toBe(403);
    });
    it('rejects an empty or unknown-field update', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const product = await make.product(seller.id);
      for (const body of [{}, { sellerId: UNKNOWN_ID }, { version: 9 }]) {
        const res = await request(app)
          .patch(`/products/${product.id}`)
          .set('Authorization', seller.auth)
          .send(body);
        expect(res.status).toBe(400);
      }
    });
  });
});
