import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import type { DataSource } from 'typeorm';
import { env } from './config/env.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { HealthRepository } from './modules/health/health.repository.js';
import { HealthService } from './modules/health/health.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';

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

  // Wiring: repository -> service -> controller -> routes
  const healthController = new HealthController(
    new HealthService(new HealthRepository(dataSource)),
  );
  app.use('/health', healthRoutes(healthController));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
