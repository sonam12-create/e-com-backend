import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { setupTestDb, teardownTestDb, testRedis } from './helpers/db.js';

const FRONTEND = 'http://localhost:5173';

describe('CORS for the browser frontend', () => {
  let app: Express;

  beforeAll(async () => {
    app = createApp({ dataSource: await setupTestDb(), redis: await testRedis() });
  });
  afterAll(teardownTestDb);

  it('allows the configured origin with credentials and exposes the headers the UI reads', async () => {
    const res = await request(app).get('/categories').set('Origin', FRONTEND);
    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const exposed = res.headers['access-control-expose-headers']!.split(',');
    expect(exposed).toEqual(
      expect.arrayContaining(['Retry-After', 'X-RateLimit-Remaining', 'Idempotent-Replayed']),
    );
  });

  it('answers the checkout preflight, including the Idempotency-Key header', async () => {
    const res = await request(app)
      .options('/orders')
      .set('Origin', FRONTEND)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,idempotency-key');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(res.headers['access-control-allow-headers']).toContain('idempotency-key');
  });

  it('does not allow other origins', async () => {
    const res = await request(app).get('/categories').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
