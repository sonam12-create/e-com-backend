import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { authenticate } from '../src/middleware/authenticate.js';
import { authorize } from '../src/middleware/authorize.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { RoleName } from '../src/shared/constants.js';

/** Exercises authenticate + authorize on a tiny app, independent of any module's routes. */
describe('authenticate + authorize middleware', () => {
  const tokens = new TokenService({
    accessSecret: process.env.ACCESS_TOKEN_SECRET!,
    refreshSecret: process.env.REFRESH_TOKEN_SECRET!,
    accessTtlSeconds: 900,
    refreshTtlDays: 7,
  });

  const app = express();
  app.get(
    '/seller-only',
    authenticate(tokens),
    authorize(RoleName.SELLER, RoleName.ADMIN),
    (req, res) => {
      res.json({ userId: req.user!.id, roles: req.user!.roles });
    },
  );
  app.use(errorHandler);

  const bearer = (roles: RoleName[]) =>
    `Bearer ${tokens.signAccessToken({ id: randomUUID(), roles })}`;

  it('returns 401 without a token', async () => {
    expect((await request(app).get('/seller-only')).status).toBe(401);
  });

  it('returns 401 for a malformed token', async () => {
    const res = await request(app).get('/seller-only').set('Authorization', 'Bearer abc.def.ghi');
    expect(res.status).toBe(401);
  });

  it('returns 403 when the user has none of the allowed roles', async () => {
    const res = await request(app)
      .get('/seller-only')
      .set('Authorization', bearer([RoleName.CUSTOMER]));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('allows a user holding any one of the allowed roles', async () => {
    const seller = await request(app)
      .get('/seller-only')
      .set('Authorization', bearer([RoleName.SELLER]));
    expect(seller.status).toBe(200);

    const admin = await request(app)
      .get('/seller-only')
      .set('Authorization', bearer([RoleName.ADMIN]));
    expect(admin.status).toBe(200);

    const multiRole = await request(app)
      .get('/seller-only')
      .set('Authorization', bearer([RoleName.CUSTOMER, RoleName.SELLER]));
    expect(multiRole.status).toBe(200);
    expect(multiRole.body.roles).toEqual(['customer', 'seller']);
  });
});
