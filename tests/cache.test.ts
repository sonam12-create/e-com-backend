import request from 'supertest';
import type { Express } from 'express';
import { Redis } from 'ioredis';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { Product } from '../src/entities/index.js';
import { RedisCacheService } from '../src/shared/cache/redis-cache.service.js';
import { logger } from '../src/shared/logger.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, testRedis, truncateAll } from './helpers/db.js';
import { factory } from './helpers/factory.js';

describe('caching (cache-aside on Redis)', () => {
  let ds: DataSource;
  let redis: Redis;
  let app: Express;
  let make: ReturnType<typeof factory>;

  beforeAll(async () => {
    ds = await setupTestDb();
    redis = await testRedis();
    app = createApp({ dataSource: ds, redis });
    make = factory(ds);
  });
  beforeEach(truncateAll);
  afterAll(teardownTestDb);

  /** Changes a row behind the API's back, so only a cache hit can return the old value. */
  const renameInDb = (id: string, name: string) => ds.getRepository(Product).update(id, { name });

  it('serves product details from the cache and invalidates them on update', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const product = await make.product(seller.id, { name: 'Original' });

    expect((await request(app).get(`/products/${product.id}`)).body.name).toBe('Original');
    expect(await redis.exists(`cache:product:${product.id}`)).toBe(1);
    expect(await redis.ttl(`cache:product:${product.id}`)).toBeGreaterThanOrEqual(60);

    await renameInDb(product.id, 'Changed directly in the DB');
    expect((await request(app).get(`/products/${product.id}`)).body.name).toBe('Original'); // hit

    await request(app)
      .patch(`/products/${product.id}`)
      .set('Authorization', seller.auth)
      .send({ name: 'Updated' });
    expect((await request(app).get(`/products/${product.id}`)).body.name).toBe('Updated');
  });

  it('caches product lists per query and retires them all when a product is created', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const category = await make.category();
    await make.product(seller.id, { categoryId: category.id, name: 'First' });
    const names = async (qs = '') =>
      (await request(app).get(`/products${qs}`)).body.data.map((p: { name: string }) => p.name);

    expect(await names()).toEqual(['First']);
    expect(await names('?sort=name')).toEqual(['First']);
    await make.product(seller.id, { categoryId: category.id, name: 'Sneaked in' });
    expect(await names()).toEqual(['First']); // still cached

    await request(app)
      .post('/products')
      .set('Authorization', seller.auth)
      .send({ categoryId: category.id, name: 'Created', price: '1.00', stock: 1 });
    expect(await names('?sort=name')).toEqual(['Created', 'First', 'Sneaked in']);
  });

  it('drops cached stock after checkout and after cancellation', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const customer = await make.user();
    await make.address(customer.id);
    const product = await make.product(seller.id, { stock: 5 });
    const stock = async () => (await request(app).get(`/products/${product.id}`)).body.stock;

    expect(await stock()).toBe(5);
    await request(app)
      .post('/cart/items')
      .set('Authorization', customer.auth)
      .send({ productId: product.id, quantity: 2 });
    const order = await request(app).post('/orders').set('Authorization', customer.auth).send({});
    expect(await stock()).toBe(3);

    await request(app).post(`/orders/${order.body.id}/cancel`).set('Authorization', customer.auth);
    expect(await stock()).toBe(5);
  });

  it('refreshes product details when their category is renamed', async () => {
    const seller = await make.user([RoleName.SELLER]);
    const admin = await make.user([RoleName.ADMIN]);
    const category = await make.category({ name: 'Old name' });
    const product = await make.product(seller.id, { categoryId: category.id });

    expect((await request(app).get(`/products/${product.id}`)).body.category.name).toBe('Old name');
    expect((await request(app).get(`/categories/${category.id}`)).body.name).toBe('Old name');
    await request(app)
      .patch(`/categories/${category.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'New name' });

    expect((await request(app).get(`/products/${product.id}`)).body.category.name).toBe('New name');
    expect((await request(app).get(`/categories/${category.id}`)).body.name).toBe('New name');
  });

  describe('RedisCacheService', () => {
    const service = () =>
      new RedisCacheService(redis, logger, { prefix: 'cache:', defaultTtlSeconds: 60 });

    it('lets only one caller rebuild a missing key (stampede protection)', async () => {
      const cache = service();
      let loads = 0;
      const loader = async () => {
        loads += 1;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return { value: 42 };
      };

      const results = await Promise.all(
        Array.from({ length: 20 }, () => cache.wrap('hot-key', loader)),
      );
      expect(loads).toBe(1);
      expect(results.every((r) => r.value === 42)).toBe(true);
      expect(await redis.exists('cache:lock:hot-key')).toBe(0); // lock released
    });

    it('deletes by prefix with SCAN and leaves other keys alone', async () => {
      const cache = service();
      for (let i = 0; i < 450; i++) await cache.set(`product:${i}`, i);
      await cache.set('category:1', 'keep');

      await cache.delByPrefix('product:');
      expect(await redis.keys('cache:product:*')).toEqual([]);
      expect(await cache.get('category:1')).toBe('keep');
    });

    it('adds jitter to the TTL and never caches null', async () => {
      const cache = service();
      await cache.set('a', 1, 100);
      const ttl = await redis.ttl('cache:a');
      expect(ttl).toBeGreaterThanOrEqual(99);
      expect(ttl).toBeLessThanOrEqual(110);

      expect(await cache.wrap('missing', async () => null)).toBeNull();
      expect(await redis.exists('cache:missing')).toBe(0);
    });
  });

  describe('when Redis is down', () => {
    let down: Redis;
    let degraded: Express;

    beforeAll(() => {
      // Nothing listens on port 1 and reconnects are off: every command fails immediately.
      down = new Redis({
        port: 1,
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        retryStrategy: () => null,
      });
      down.on('error', () => {});
      degraded = createApp({
        dataSource: ds,
        redis: down,
        rateLimits: {
          global: { limit: 1, windowMs: 60_000 },
          login: { limit: 1, windowMs: 60_000 },
          register: { limit: 1, windowMs: 60_000 },
          refresh: { limit: 1, windowMs: 60_000 },
          checkout: { limit: 1, windowMs: 60_000 },
        },
      });
    });
    afterAll(() => down.disconnect());

    it('fails open: reads come from the database and limits are skipped', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const product = await make.product(seller.id, { name: 'Still here' });

      for (let i = 0; i < 3; i++) {
        const res = await request(degraded).get(`/products/${product.id}`);
        expect(res.status).toBe(200);
        expect(res.body.name).toBe('Still here');
      }
      const health = await request(degraded).get('/health');
      expect(health.status).toBe(200);
      expect(health.body).toMatchObject({ status: 'degraded', checks: { redis: 'down' } });
    });

    it('refuses an idempotent checkout (503) rather than risk a duplicate order', async () => {
      const customer = await make.user();
      const res = await request(degraded)
        .post('/orders')
        .set('Authorization', customer.auth)
        .set('Idempotency-Key', 'key-12345678')
        .send({});
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('IDEMPOTENCY_UNAVAILABLE');
    });
  });
});
