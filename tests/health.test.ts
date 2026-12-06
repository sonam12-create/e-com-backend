import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { setupTestDb, teardownTestDb } from './helpers/db.js';

describe('GET /health', () => {
  let app: Express;

  beforeAll(async () => {
    app = createApp({ dataSource: await setupTestDb() });
  });

  afterAll(teardownTestDb);

  it('returns 200 when the database is reachable', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/nope');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
