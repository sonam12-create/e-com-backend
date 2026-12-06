import request from 'supertest';
import { AppDataSource } from '../src/config/data-source.js';
import { createApp } from '../src/app.js';

describe('GET /health', () => {
  beforeAll(async () => {
    await AppDataSource.initialize();
  });

  afterAll(async () => {
    await AppDataSource.destroy();
  });

  it('returns 200 when the database is reachable', async () => {
    const res = await request(createApp({ dataSource: AppDataSource })).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const res = await request(createApp({ dataSource: AppDataSource })).get('/nope');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
