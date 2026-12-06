import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import type { DataSource } from 'typeorm';
import { env } from './config/env.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { authenticate } from './middleware/authenticate.js';
import { HealthRepository } from './modules/health/health.repository.js';
import { HealthService } from './modules/health/health.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { UsersRepository } from './modules/users/users.repository.js';
import { TokenService } from './modules/auth/token.service.js';
import { RefreshTokenRepository } from './modules/auth/auth.repository.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { authRoutes } from './modules/auth/auth.routes.js';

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

  // Wiring: repository -> service -> controller -> routes (constructor injection only)
  const tokenService = new TokenService({
    accessSecret: env.ACCESS_TOKEN_SECRET,
    refreshSecret: env.REFRESH_TOKEN_SECRET,
    accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });
  const requireAuth = authenticate(tokenService);
  const usersRepository = new UsersRepository(dataSource);

  const healthController = new HealthController(
    new HealthService(new HealthRepository(dataSource)),
  );
  const authController = new AuthController(
    new AuthService(usersRepository, new RefreshTokenRepository(dataSource), tokenService),
    { name: 'refresh_token', path: '/auth', secure: env.isProduction },
    tokenService.accessTtlSeconds,
  );

  app.use('/health', healthRoutes(healthController));
  app.use('/auth', authRoutes(authController, requireAuth));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
