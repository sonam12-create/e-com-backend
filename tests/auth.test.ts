import request from 'supertest';
import jwt from 'jsonwebtoken';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.js';
import { RefreshToken, User } from '../src/entities/index.js';
import { setupTestDb, teardownTestDb, truncateAll, testRedis } from './helpers/db.js';
import { asCookie, rawRefreshCookie, refreshCookieFrom } from './helpers/auth.js';

const PASSWORD = 'correct-horse-battery';

describe('auth', () => {
  let ds: DataSource;
  let app: Express;

  beforeAll(async () => {
    ds = await setupTestDb();
    app = createApp({ dataSource: ds, redis: await testRedis() });
  });

  beforeEach(truncateAll);
  afterAll(teardownTestDb);

  const register = (body: Record<string, unknown> = {}) =>
    request(app)
      .post('/auth/register')
      .send({ email: 'Jane@Example.com', password: PASSWORD, name: 'Jane', ...body });

  const login = (email = 'jane@example.com', password = PASSWORD) =>
    request(app).post('/auth/login').send({ email, password });

  const refresh = (token?: string) => {
    const req = request(app).post('/auth/refresh');
    return token ? req.set('Cookie', asCookie(token)) : req;
  };

  describe('POST /auth/register', () => {
    it('creates a customer by default and starts a session', async () => {
      const res = await register();

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({
        email: 'jane@example.com',
        name: 'Jane',
        roles: ['customer'],
        isActive: true,
      });
      expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      expect(typeof res.body.accessToken).toBe('string');
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|tokenHash/);

      const cookie = rawRefreshCookie(res)!;
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\/auth/);
    });

    it('stores a bcrypt hash (cost 12) and only an HMAC of the refresh token', async () => {
      const res = await register();
      const raw = refreshCookieFrom(res)!;

      const user = await ds
        .getRepository(User)
        .createQueryBuilder('u')
        .addSelect('u.passwordHash')
        .getOneOrFail();
      expect(user.passwordHash).toMatch(/^\$2[aby]\$12\$/);

      const token = await ds.getRepository(RefreshToken).findOneByOrFail({ userId: user.id });
      expect(token.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(token.tokenHash).not.toContain(raw);
    });

    it('allows registering as a seller', async () => {
      const res = await register({ role: 'seller' });
      expect(res.status).toBe(201);
      expect(res.body.user.roles).toEqual(['seller']);
    });

    it('refuses to register an admin (privilege escalation guard)', async () => {
      const res = await register({ role: 'admin' });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'body.role' })]),
      );
      expect(await ds.getRepository(User).count()).toBe(0);
    });

    it('rejects unknown fields, weak passwords and bad emails', async () => {
      expect((await register({ roles: ['admin'] })).status).toBe(400);
      expect((await register({ isActive: false })).status).toBe(400);
      expect((await register({ password: 'short' })).status).toBe(400);
      expect((await register({ email: 'not-an-email' })).status).toBe(400);
    });

    it('returns 409 for an email that is already registered (any case)', async () => {
      await register();
      const res = await register({ email: 'JANE@example.com' });
      expect(res.status).toBe(409);
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(async () => {
      await register();
    });

    it('logs in with the right password (email is case-insensitive)', async () => {
      const res = await login('JANE@EXAMPLE.COM');
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('jane@example.com');
      expect(refreshCookieFrom(res)).toBeDefined();
    });

    it('gives the same 401 for a wrong password and an unknown email', async () => {
      const wrongPassword = await login('jane@example.com', 'wrong-password');
      const unknownEmail = await login('nobody@example.com');

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(wrongPassword.body).toEqual(unknownEmail.body);
      expect(refreshCookieFrom(wrongPassword)).toBeUndefined();
    });

    it('does not let an inactive user log in', async () => {
      await ds.getRepository(User).update({ email: 'jane@example.com' }, { isActive: false });
      const res = await login();
      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe('Invalid email or password');
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh token within the same family', async () => {
      const first = refreshCookieFrom(await register())!;

      const res = await refresh(first);
      const second = refreshCookieFrom(res)!;

      expect(res.status).toBe(200);
      expect(typeof res.body.accessToken).toBe('string');
      expect(second).toBeDefined();
      expect(second).not.toBe(first);

      const tokens = await ds.getRepository(RefreshToken).find({ order: { createdAt: 'ASC' } });
      expect(tokens).toHaveLength(2);
      expect(tokens[0]!.familyId).toBe(tokens[1]!.familyId);
      expect(tokens[0]!.revokedAt).not.toBeNull();
      expect(tokens[0]!.replacedByTokenId).toBe(tokens[1]!.id);
      expect(tokens[1]!.revokedAt).toBeNull();
    });

    it('detects reuse of a rotated token and revokes the whole family', async () => {
      const first = refreshCookieFrom(await register())!;
      const second = refreshCookieFrom(await refresh(first))!;

      const reuse = await refresh(first);
      expect(reuse.status).toBe(401);

      // The legitimate-looking newer token is now dead too.
      const afterReuse = await refresh(second);
      expect(afterReuse.status).toBe(401);

      const all = await ds.getRepository(RefreshToken).find();
      expect(all).toHaveLength(2);
      expect(all.every((t) => t.revokedAt !== null)).toBe(true);
    });

    it('lets only one of two concurrent refreshes with the same token succeed', async () => {
      const token = refreshCookieFrom(await register())!;
      const results = await Promise.all([refresh(token), refresh(token)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });

    it('rejects a missing, unknown or expired refresh token', async () => {
      expect((await refresh()).status).toBe(401);
      expect((await refresh('not-a-real-token')).status).toBe(401);

      const token = refreshCookieFrom(await register())!;
      await ds
        .getRepository(RefreshToken)
        .createQueryBuilder()
        .update()
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .execute();
      const res = await refresh(token);
      expect(res.status).toBe(401);
      expect(rawRefreshCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
    });

    it('does not refresh an inactive user', async () => {
      const token = refreshCookieFrom(await register())!;
      await ds.getRepository(User).update({ email: 'jane@example.com' }, { isActive: false });
      expect((await refresh(token)).status).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the refresh token and clears the cookie', async () => {
      const token = refreshCookieFrom(await register())!;

      const res = await request(app).post('/auth/logout').set('Cookie', asCookie(token));
      expect(res.status).toBe(204);
      expect(rawRefreshCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);

      expect((await refresh(token)).status).toBe(401);
    });

    it('is a no-op without a cookie', async () => {
      expect((await request(app).post('/auth/logout')).status).toBe(204);
    });
  });

  describe('GET /auth/me', () => {
    it('returns the current user for a valid access token', async () => {
      const { body } = await register({ role: 'seller' });
      const res = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ email: 'jane@example.com', roles: ['seller'] });
      expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('returns 401 without a token, with an expired token or a forged one', async () => {
      const { body } = await register();

      expect((await request(app).get('/auth/me')).status).toBe(401);

      const expired = jwt.sign(
        { roles: ['customer'], exp: Math.floor(Date.now() / 1000) - 60 },
        process.env.ACCESS_TOKEN_SECRET!,
        { subject: body.user.id },
      );
      const expiredRes = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${expired}`);
      expect(expiredRes.status).toBe(401);

      const forged = jwt.sign({ roles: ['admin'] }, 'some-other-secret-that-is-long-enough!!', {
        subject: body.user.id,
      });
      expect(
        (await request(app).get('/auth/me').set('Authorization', `Bearer ${forged}`)).status,
      ).toBe(401);

      // A refresh-secret-signed token is not an access token.
      const wrongKey = jwt.sign({ roles: ['admin'] }, process.env.REFRESH_TOKEN_SECRET!, {
        subject: body.user.id,
      });
      expect(
        (await request(app).get('/auth/me').set('Authorization', `Bearer ${wrongKey}`)).status,
      ).toBe(401);
    });
  });
});
