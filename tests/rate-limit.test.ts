import request from 'supertest';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { DEFAULT_RATE_LIMITS, type RateLimitConfig } from '../src/config/rate-limits.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, testRedis, truncateAll } from './helpers/db.js';
import { factory } from './helpers/factory.js';

describe('rate limiting', () => {
  let ds: DataSource;
  let redis: Redis;
  let make: ReturnType<typeof factory>;

  beforeAll(async () => {
    ds = await setupTestDb();
    redis = await testRedis();
    make = factory(ds);
  });
  beforeEach(truncateAll);
  afterAll(teardownTestDb);

  const appWith = (overrides: Partial<RateLimitConfig>): Express =>
    createApp({ dataSource: ds, redis, rateLimits: { ...DEFAULT_RATE_LIMITS, ...overrides } });

  it('applies the global per-IP limit with standard headers, then 429 + Retry-After', async () => {
    const app = appWith({ global: { limit: 3, windowMs: 60_000 } });

    for (const remaining of ['2', '1', '0']) {
      const res = await request(app).get('/categories');
      expect(res.status).toBe(200);
      expect(res.headers['x-ratelimit-limit']).toBe('3');
      expect(res.headers['x-ratelimit-remaining']).toBe(remaining);
      expect(Number(res.headers['x-ratelimit-reset'])).toBeGreaterThan(0);
    }

    const blocked = await request(app).get('/categories');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);

    // Health checks are never limited.
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('ignores a spoofed X-Forwarded-For when no proxy is trusted', async () => {
    const app = appWith({ global: { limit: 2, windowMs: 60_000 } });
    for (const ip of ['1.1.1.1', '2.2.2.2']) {
      await request(app).get('/categories').set('X-Forwarded-For', ip);
    }
    const res = await request(app).get('/categories').set('X-Forwarded-For', '3.3.3.3');
    expect(res.status).toBe(429);
  });

  it('allows 5 login attempts per IP + email per 15 minutes', async () => {
    const app = appWith({});
    const login = (email: string) =>
      request(app).post('/auth/login').send({ email, password: 'wrong-password' });

    for (let i = 0; i < 5; i++) expect((await login('victim@example.com')).status).toBe(401);
    const blocked = await login('VICTIM@example.com'); // same bucket, case-insensitive
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(14 * 60);

    // A different account from the same IP has its own bucket.
    expect((await login('someone-else@example.com')).status).toBe(401);
  });

  it('limits registration and refresh', async () => {
    const app = appWith({ register: { limit: 1, windowMs: 60_000 } });
    const body = { email: 'new@example.com', password: 'a-long-password', name: 'New' };
    expect((await request(app).post('/auth/register').send(body)).status).toBe(201);
    expect((await request(app).post('/auth/register').send(body)).status).toBe(429);

    const refreshApp = appWith({ refresh: { limit: 2, windowMs: 60_000 } });
    for (let i = 0; i < 2; i++) {
      expect((await request(refreshApp).post('/auth/refresh')).status).toBe(401);
    }
    expect((await request(refreshApp).post('/auth/refresh')).status).toBe(429);
  });

  it('limits checkout per user, not per IP', async () => {
    const app = appWith({ checkout: { limit: 2, windowMs: 60_000 } });
    const alice = await make.user([RoleName.CUSTOMER]);
    const bob = await make.user([RoleName.CUSTOMER]);
    const checkout = (auth: string) =>
      request(app).post('/orders').set('Authorization', auth).send({});

    // No address yet, so these are 400s, but they still count.
    expect((await checkout(alice.auth)).status).toBe(400);
    expect((await checkout(alice.auth)).status).toBe(400);
    expect((await checkout(alice.auth)).status).toBe(429);
    expect((await checkout(bob.auth)).status).toBe(400);
  });

  it('uses a sliding window: a slot frees up once the oldest request ages out', async () => {
    const app = appWith({ global: { limit: 2, windowMs: 1_000 } });
    await request(app).get('/categories');
    await new Promise((resolve) => setTimeout(resolve, 600));
    await request(app).get('/categories');
    expect((await request(app).get('/categories')).status).toBe(429);

    // After ~1 s the first request leaves the window but the second has not.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await request(app).get('/categories')).status).toBe(200);
    expect((await request(app).get('/categories')).status).toBe(429);
  });
});
