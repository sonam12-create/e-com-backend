import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { RefreshToken } from '../src/entities/index.js';
import { RoleName } from '../src/shared/constants.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { factory, UNKNOWN_ID } from './helpers/factory.js';

describe('users', () => {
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

  describe('GET /users (admin)', () => {
    it('lists users with pagination meta and filters', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      await make.user([RoleName.SELLER, RoleName.CUSTOMER], { name: 'Sally Seller' });
      await make.user([RoleName.CUSTOMER]);

      const all = await request(app).get('/users?limit=2').set('Authorization', admin.auth);
      expect(all.status).toBe(200);
      expect(all.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
      expect(all.body.data).toHaveLength(2);

      const sellers = await request(app).get('/users?role=seller').set('Authorization', admin.auth);
      expect(sellers.body.meta.total).toBe(1);
      expect(sellers.body.data[0].roles).toEqual(['customer', 'seller']);

      const search = await request(app).get('/users?search=sally').set('Authorization', admin.auth);
      expect(search.body.data.map((u: { name: string }) => u.name)).toEqual(['Sally Seller']);
    });

    it('caps limit at 50 and rejects bad query values', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      expect(
        (await request(app).get('/users?limit=51').set('Authorization', admin.auth)).status,
      ).toBe(400);
      expect(
        (await request(app).get('/users?page=0').set('Authorization', admin.auth)).status,
      ).toBe(400);
      expect(
        (await request(app).get('/users?role=root').set('Authorization', admin.auth)).status,
      ).toBe(400);
    });

    it('is 401 without a token and 403 for non-admins', async () => {
      const seller = await make.user([RoleName.SELLER]);
      expect((await request(app).get('/users')).status).toBe(401);
      expect((await request(app).get('/users').set('Authorization', seller.auth)).status).toBe(403);
    });
  });

  describe('GET/PATCH /users/:id', () => {
    it('lets users read and rename themselves but not others', async () => {
      const me = await make.user();
      const other = await make.user();

      expect((await request(app).get(`/users/${me.id}`).set('Authorization', me.auth)).status).toBe(
        200,
      );
      expect(
        (await request(app).get(`/users/${other.id}`).set('Authorization', me.auth)).status,
      ).toBe(403);

      const renamed = await request(app)
        .patch(`/users/${me.id}`)
        .set('Authorization', me.auth)
        .send({ name: 'New Name' });
      expect(renamed.status).toBe(200);
      expect(renamed.body.name).toBe('New Name');
      expect(renamed.body).not.toHaveProperty('passwordHash');

      const forbidden = await request(app)
        .patch(`/users/${other.id}`)
        .set('Authorization', me.auth)
        .send({ name: 'Hacked' });
      expect(forbidden.status).toBe(403);
    });

    it('rejects role, status or unknown fields in a profile update', async () => {
      const me = await make.user();
      for (const body of [{ roles: ['admin'] }, { isActive: false }, { email: 'x@y.z' }, {}]) {
        const res = await request(app)
          .patch(`/users/${me.id}`)
          .set('Authorization', me.auth)
          .send(body);
        expect(res.status).toBe(400);
      }
    });

    it('lets an admin read anyone, with 404 for unknown and 400 for malformed ids', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      const other = await make.user();
      expect(
        (await request(app).get(`/users/${other.id}`).set('Authorization', admin.auth)).status,
      ).toBe(200);
      expect(
        (await request(app).get(`/users/${UNKNOWN_ID}`).set('Authorization', admin.auth)).status,
      ).toBe(404);
      expect(
        (await request(app).get('/users/not-a-uuid').set('Authorization', admin.auth)).status,
      ).toBe(400);
    });
  });

  describe('PUT /users/:id/roles (admin)', () => {
    it('replaces the role set', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      const target = await make.user([RoleName.CUSTOMER]);

      const res = await request(app)
        .put(`/users/${target.id}/roles`)
        .set('Authorization', admin.auth)
        .send({ roles: ['seller', 'customer', 'seller'] });
      expect(res.status).toBe(200);
      expect(res.body.roles).toEqual(['customer', 'seller']);
    });

    it('rejects an empty or unknown role list and self-demotion', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      const target = await make.user();
      const put = (id: string, roles: unknown) =>
        request(app).put(`/users/${id}/roles`).set('Authorization', admin.auth).send({ roles });

      expect((await put(target.id, [])).status).toBe(400);
      expect((await put(target.id, ['superuser'])).status).toBe(400);
      expect((await put(admin.id, ['customer'])).status).toBe(400);
      expect((await put(UNKNOWN_ID, ['customer'])).status).toBe(404);
    });

    it('is forbidden for non-admins (no self-promotion)', async () => {
      const seller = await make.user([RoleName.SELLER]);
      const res = await request(app)
        .put(`/users/${seller.id}/roles`)
        .set('Authorization', seller.auth)
        .send({ roles: ['admin'] });
      expect(res.status).toBe(403);
    });
  });

  describe('PATCH /users/:id/status (admin)', () => {
    it('deactivates a user and revokes their sessions', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      const target = await make.user();
      await ds.getRepository(RefreshToken).save({
        userId: target.id,
        tokenHash: 'a'.repeat(64),
        familyId: UNKNOWN_ID,
        expiresAt: new Date(Date.now() + 60_000),
      });

      const res = await request(app)
        .patch(`/users/${target.id}/status`)
        .set('Authorization', admin.auth)
        .send({ isActive: false });
      expect(res.status).toBe(200);
      expect(res.body.isActive).toBe(false);

      const token = await ds.getRepository(RefreshToken).findOneByOrFail({ userId: target.id });
      expect(token.revokedAt).not.toBeNull();
    });

    it('does not let an admin deactivate themselves, and is 403 for others', async () => {
      const admin = await make.user([RoleName.ADMIN]);
      const customer = await make.user();
      const selfRes = await request(app)
        .patch(`/users/${admin.id}/status`)
        .set('Authorization', admin.auth)
        .send({ isActive: false });
      expect(selfRes.status).toBe(400);

      const res = await request(app)
        .patch(`/users/${admin.id}/status`)
        .set('Authorization', customer.auth)
        .send({ isActive: false });
      expect(res.status).toBe(403);
    });
  });
});
