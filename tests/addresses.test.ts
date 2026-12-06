import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory, UNKNOWN_ID } from './helpers/factory.js';

const HOME = {
  label: 'Home',
  recipientName: 'Jane Doe',
  line1: '12 MG Road',
  city: 'Pune',
  postalCode: '411001',
  countryCode: 'in',
};

describe('addresses (/users/me/addresses)', () => {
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

  it('creates the first address as default and normalises the country code', async () => {
    const me = await make.user();
    const res = await request(app)
      .post('/users/me/addresses')
      .set('Authorization', me.auth)
      .send(HOME);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ label: 'Home', isDefault: true, countryCode: 'IN' });
    expect(res.body).not.toHaveProperty('userId');
  });

  it('switches the default address and keeps exactly one', async () => {
    const me = await make.user();
    const post = (body: object) =>
      request(app).post('/users/me/addresses').set('Authorization', me.auth).send(body);
    const home = (await post(HOME)).body;
    const work = (await post({ ...HOME, label: 'Work' })).body;
    expect(work.isDefault).toBe(false);

    const res = await request(app)
      .post(`/users/me/addresses/${work.id}/default`)
      .set('Authorization', me.auth);
    expect(res.status).toBe(200);

    const list = await request(app).get('/users/me/addresses').set('Authorization', me.auth);
    const defaults = list.body.data.filter((a: { isDefault: boolean }) => a.isDefault);
    expect(defaults.map((a: { id: string }) => a.id)).toEqual([work.id]);

    // Deleting the default promotes the remaining address.
    await request(app).delete(`/users/me/addresses/${work.id}`).set('Authorization', me.auth);
    const after = await request(app).get('/users/me/addresses').set('Authorization', me.auth);
    expect(after.body.data).toEqual([expect.objectContaining({ id: home.id, isDefault: true })]);
  });

  it('updates an address and refuses to unset the only default', async () => {
    const me = await make.user();
    const created = (
      await request(app).post('/users/me/addresses').set('Authorization', me.auth).send(HOME)
    ).body;

    const updated = await request(app)
      .patch(`/users/me/addresses/${created.id}`)
      .set('Authorization', me.auth)
      .send({ city: 'Mumbai', line2: 'Flat 4' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ city: 'Mumbai', line2: 'Flat 4' });

    const unset = await request(app)
      .patch(`/users/me/addresses/${created.id}`)
      .set('Authorization', me.auth)
      .send({ isDefault: false });
    expect(unset.status).toBe(400);
  });

  it("never exposes or changes another user's address (404)", async () => {
    const owner = await make.user();
    const other = await make.user();
    const address = await make.address(owner.id);

    for (const req of [
      request(app).patch(`/users/me/addresses/${address.id}`).send({ city: 'X' }),
      request(app).post(`/users/me/addresses/${address.id}/default`),
      request(app).delete(`/users/me/addresses/${address.id}`),
    ]) {
      expect((await req.set('Authorization', other.auth)).status).toBe(404);
    }
    const otherList = await request(app)
      .get('/users/me/addresses')
      .set('Authorization', other.auth);
    expect(otherList.body.data).toEqual([]);
  });

  it('validates input and requires authentication', async () => {
    const me = await make.user();
    const post = (body: object) =>
      request(app).post('/users/me/addresses').set('Authorization', me.auth).send(body);

    expect((await post({ ...HOME, countryCode: 'IND' })).status).toBe(400);
    expect((await post({ ...HOME, userId: UNKNOWN_ID })).status).toBe(400);
    expect((await post({ label: 'Only label' })).status).toBe(400);
    expect((await request(app).get('/users/me/addresses')).status).toBe(401);
    expect(
      (
        await request(app)
          .patch(`/users/me/addresses/${UNKNOWN_ID}`)
          .set('Authorization', me.auth)
          .send({ city: 'X' })
      ).status,
    ).toBe(404);
  });
});
