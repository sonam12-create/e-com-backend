import { Router, type RequestHandler } from 'express';
import { validate } from '../../middleware/validate.js';
import type { AuthController } from './auth.controller.js';
import { loginSchema, registerSchema } from './auth.schema.js';

export interface AuthRateLimits {
  login: RequestHandler;
  register: RequestHandler;
  refresh: RequestHandler;
}

export function authRoutes(
  controller: AuthController,
  authenticate: RequestHandler,
  limits: AuthRateLimits,
): Router {
  const router = Router();
  // Limiters run before validation so malformed attempts count too.
  router.post(
    '/register',
    limits.register,
    validate({ body: registerSchema }),
    controller.register,
  );
  router.post('/login', limits.login, validate({ body: loginSchema }), controller.login);
  router.post('/refresh', limits.refresh, controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', authenticate, controller.me);
  return router;
}
