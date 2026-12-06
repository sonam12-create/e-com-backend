import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import type { DataSource } from 'typeorm';
import { env } from './config/env.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { authenticate, optionalAuthenticate } from './middleware/authenticate.js';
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
}

/** Builds the Express app (composition root). Does not listen. */
export function createApp({ dataSource }: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: true,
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

  const usersRepository = new UsersRepository(dataSource);
  const refreshTokenRepository = new RefreshTokenRepository(dataSource);
  const addressesRepository = new AddressesRepository(dataSource);
  const categoriesRepository = new CategoriesRepository(dataSource);
  const productsRepository = new ProductsRepository(dataSource);
  const cartRepository = new CartRepository(dataSource);
  const ordersRepository = new OrdersRepository(dataSource);

  const healthController = new HealthController(
    new HealthService(new HealthRepository(dataSource)),
  );
  const authController = new AuthController(
    new AuthService(usersRepository, refreshTokenRepository, tokenService),
    { name: 'refresh_token', path: '/auth', secure: env.isProduction },
    tokenService.accessTtlSeconds,
  );
  const usersController = new UsersController(
    new UsersService(usersRepository, refreshTokenRepository),
  );
  const addressesController = new AddressesController(new AddressesService(addressesRepository));
  const categoriesController = new CategoriesController(
    new CategoriesService(categoriesRepository),
  );
  const productsController = new ProductsController(
    new ProductsService(productsRepository, categoriesRepository),
  );
  const cartController = new CartController(new CartService(cartRepository, productsRepository));
  const ordersController = new OrdersController(
    new OrdersService(ordersRepository, cartRepository, addressesRepository),
  );

  // ---- Routes
  app.use('/health', healthRoutes(healthController));
  app.use('/docs', docsRoutes());
  app.use('/auth', authRoutes(authController, requireAuth));
  // Must be mounted before /users so "me" is not parsed as a user id.
  app.use('/users/me/addresses', addressesRoutes(addressesController, requireAuth));
  app.use('/users', usersRoutes(usersController, requireAuth));
  app.use('/categories', categoriesRoutes(categoriesController, requireAuth));
  app.use('/products', productsRoutes(productsController, requireAuth, maybeAuth));
  app.use('/cart', cartRoutes(cartController, requireAuth));
  app.use('/orders', ordersRoutes(ordersController, requireAuth));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
