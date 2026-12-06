import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory, UNKNOWN_ID } from './helpers/factory.js';

describe('categories', () => {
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

  it('is publicly readable with pagination', async () => {
    await make.category({ name: 'Books', slug: 'books' });
    await make.category({ name: 'Audio', slug: 'audio' });

    const list = await request(app).get('/categories?limit=1');
    expect(list.status).toBe(200);
    expect(list.body).toEqual({
      data: [expect.objectContaining({ name: 'Audio', slug: 'audio' })],
      meta: { page: 1, limit: 1, total: 2 },
    });

    const one = await request(app).get(`/categories/${list.body.data[0].id}`);
    expect(one.status).toBe(200);
    expect((await request(app).get(`/categories/${UNKNOWN_ID}`)).status).toBe(404);
  });

  it('lets an admin create (with a derived slug), update and delete', async () => {
    const admin = await make.user([RoleName.ADMIN]);
    const created = await request(app)
      .post('/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Home & Kitchen' });
    expect(created.status).toBe(201);
    expect(created.body.slug).toBe('home-and-kitchen');

    const updated = await request(app)
      .patch(`/categories/${created.body.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'Kitchen' });
    expect(updated.body).toMatchObject({ name: 'Kitchen', slug: 'home-and-kitchen' });

    const removed = await request(app)
      .delete(`/categories/${created.body.id}`)
      .set('Authorization', admin.auth);
    expect(removed.status).toBe(204);
  });

  it('returns 409 for duplicates and for deleting a category that has products', async () => {
    const admin = await make.user([RoleName.ADMIN]);
    const seller = await make.user([RoleName.SELLER]);
    const category = await make.category({ name: 'Books', slug: 'books' });
    await make.product(seller.id, { categoryId: category.id });

    const dup = await request(app)
      .post('/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Books' });
    expect(dup.status).toBe(409);

    const inUse = await request(app)
      .delete(`/categories/${category.id}`)
      .set('Authorization', admin.auth);
    expect(inUse.status).toBe(409);
  });

  it('validates input', async () => {
    const admin = await make.user([RoleName.ADMIN]);
    const post = (body: object) =>
      request(app).post('/categories').set('Authorization', admin.auth).send(body);
    expect((await post({})).status).toBe(400);
    expect((await post({ name: 'X', slug: 'Not A Slug' })).status).toBe(400);
    expect((await post({ name: 'X', id: UNKNOWN_ID })).status).toBe(400);
  });

  it('restricts writes to admins (401/403)', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const category = await make.category();
    expect((await request(app).post('/categories').send({ name: 'X' })).status).toBe(401);
    for (const req of [
      request(app).post('/categories').send({ name: 'X' }),
      request(app).patch(`/categories/${category.id}`).send({ name: 'X' }),
      request(app).delete(`/categories/${category.id}`),
    ]) {
      expect((await req.set('Authorization', seller.auth)).status).toBe(403);
    }
  });
});
