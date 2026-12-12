import { createHash } from 'node:crypto';
import express, { type Express, type Request, type RequestHandler } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import type { Redis } from 'ioredis';
import type { DataSource } from 'typeorm';
import { env } from './config/env.js';
import { DEFAULT_RATE_LIMITS, type RateLimitConfig } from './config/rate-limits.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { authenticate, optionalAuthenticate } from './middleware/authenticate.js';
import {
  noRateLimit,
  rateLimit,
  RedisRateLimitStore,
  type RateLimitOptions,
} from './middleware/rate-limiter.js';
import { RedisCacheService } from './shared/cache/redis-cache.service.js';
import { RedisIdempotencyStore } from './shared/idempotency/idempotency.store.js';
import { docsRoutes } from './docs/docs.routes.js';
import { HealthRepository } from './modules/health/health.repository.js';
import { HealthService } from './modules/health/health.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { TokenService } from './modules/auth/token.service.js';
import { RefreshTokenRepository } from './modules/auth/auth.repository.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { UsersRepository } from './modules/users/users.repository.js';
import { UsersService } from './modules/users/users.service.js';
import { UsersController } from './modules/users/users.controller.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { AddressesRepository } from './modules/addresses/addresses.repository.js';
import { AddressesService } from './modules/addresses/addresses.service.js';
import { AddressesController } from './modules/addresses/addresses.controller.js';
import { addressesRoutes } from './modules/addresses/addresses.routes.js';
import { CategoriesRepository } from './modules/categories/categories.repository.js';
import { CategoriesService } from './modules/categories/categories.service.js';
import { CategoriesController } from './modules/categories/categories.controller.js';
import { categoriesRoutes } from './modules/categories/categories.routes.js';
import { ProductsRepository } from './modules/products/products.repository.js';
import { ProductsService } from './modules/products/products.service.js';
import { ProductsController } from './modules/products/products.controller.js';
import { productsRoutes } from './modules/products/products.routes.js';
import { CartRepository } from './modules/cart/cart.repository.js';
import { CartService } from './modules/cart/cart.service.js';
import { CartController } from './modules/cart/cart.controller.js';
import { cartRoutes } from './modules/cart/cart.routes.js';
import { OrdersRepository } from './modules/orders/orders.repository.js';
import { OrdersService } from './modules/orders/orders.service.js';
import { OrdersController } from './modules/orders/orders.controller.js';
import { ordersRoutes } from './modules/orders/orders.routes.js';

export interface AppDependencies {
  dataSource: DataSource;
  redis: Redis;
  /** Defaults to DEFAULT_RATE_LIMITS, or off when RATE_LIMIT_ENABLED=false. */
  rateLimits?: RateLimitConfig | false;
}

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

const clientIp = (req: Request) => req.ip ?? 'unknown';
/** The email is hashed so the limiter never stores addresses in Redis. */
const ipAndEmail = (req: Request) => {
  const body: unknown = req.body;
  const email =
    body && typeof body === 'object' && 'email' in body && typeof body.email === 'string'
      ? body.email.trim().toLowerCase()
      : '';
  return `${clientIp(req)}:${createHash('sha256').update(email).digest('hex').slice(0, 32)}`;
};

/** Builds the Express app (composition root). Does not listen. */
export function createApp({
  dataSource,
  redis,
  rateLimits = env.RATE_LIMIT_ENABLED ? DEFAULT_RATE_LIMITS : false,
}: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  // Decides what req.ip is (and therefore the rate-limit key) behind a reverse proxy.
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: true,
      // Browsers hide non-safelisted response headers from cross-origin JS unless exposed.
      exposedHeaders: [
        'Retry-After',
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
        'X-RateLimit-Reset',
        'Idempotent-Replayed',
      ],
    }),
  );
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());
  app.use(pinoHttp({ logger, autoLogging: !env.isTest }));

  // ---- Composition: repositories -> services -> controllers (constructor injection only)
  const tokenService = new TokenService({
    accessSecret: env.ACCESS_TOKEN_SECRET,
    refreshSecret: env.REFRESH_TOKEN_SECRET,
    accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });
  const requireAuth = authenticate(tokenService);
  const maybeAuth = optionalAuthenticate(tokenService);

  const cache = new RedisCacheService(redis, logger, {
    prefix: 'cache:',
    defaultTtlSeconds: env.CACHE_TTL_SECONDS,
  });
  const idempotency = new RedisIdempotencyStore(redis, logger, {
    prefix: 'idem:',
    ttlSeconds: IDEMPOTENCY_TTL_SECONDS,
  });
  const rateLimitStore = new RedisRateLimitStore(redis);
  const limiter = (name: keyof RateLimitConfig, key: RateLimitOptions['key']): RequestHandler =>
    rateLimits
      ? rateLimit(rateLimitStore, logger, { name, key, ...rateLimits[name] })
      : noRateLimit;

  const usersRepository = new UsersRepository(dataSource);
  const refreshTokenRepository = new RefreshTokenRepository(dataSource);
  const addressesRepository = new AddressesRepository(dataSource);
  const categoriesRepository = new CategoriesRepository(dataSource);
  const productsRepository = new ProductsRepository(dataSource);
  const cartRepository = new CartRepository(dataSource);
  const ordersRepository = new OrdersRepository(dataSource);

  const healthController = new HealthController(
    new HealthService(new HealthRepository(dataSource, redis)),
  );
  const authController = new AuthController(
    new AuthService(usersRepository, refreshTokenRepository, tokenService),
    { name: 'refresh_token', path: env.REFRESH_COOKIE_PATH, secure: env.isProduction },
    tokenService.accessTtlSeconds,
  );
  const usersController = new UsersController(
    new UsersService(usersRepository, refreshTokenRepository),
  );
  const addressesController = new AddressesController(new AddressesService(addressesRepository));
  const categoriesController = new CategoriesController(
    new CategoriesService(categoriesRepository, cache),
  );
  const productsController = new ProductsController(
    new ProductsService(productsRepository, categoriesRepository, cache),
  );
  const cartController = new CartController(new CartService(cartRepository, productsRepository));
  const ordersController = new OrdersController(
    new OrdersService(ordersRepository, cartRepository, addressesRepository, cache, idempotency),
  );

  // ---- Routes
  app.use('/health', healthRoutes(healthController));
  app.use('/docs', docsRoutes());
  // API responses are per user and change often: no shared (CDN / proxy) or browser caching.
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(limiter('global', clientIp));
  app.use(
    '/auth',
    authRoutes(authController, requireAuth, {
      login: limiter('login', ipAndEmail),
      register: limiter('register', ipAndEmail),
      refresh: limiter('refresh', clientIp),
    }),
  );
  // Must be mounted before /users so "me" is not parsed as a user id.
  app.use('/users/me/addresses', addressesRoutes(addressesController, requireAuth));
  app.use('/users', usersRoutes(usersController, requireAuth));
  app.use('/categories', categoriesRoutes(categoriesController, requireAuth));
  app.use('/products', productsRoutes(productsController, requireAuth, maybeAuth));
  app.use('/cart', cartRoutes(cartController, requireAuth));
  app.use(
    '/orders',
    ordersRoutes(
      ordersController,
      requireAuth,
      limiter('checkout', (req) => req.user?.id),
    ),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
