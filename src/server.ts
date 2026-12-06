import 'reflect-metadata';
import type { Server } from 'node:http';
import { env } from './config/env.js';
import { AppDataSource } from './config/data-source.js';
import { connectRedis, createRedis } from './config/redis.js';
import { createApp } from './app.js';
import { logger } from './shared/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function bootstrap(): Promise<void> {
  await AppDataSource.initialize();
  logger.info({ db: env.dbName }, 'Database connected');

  const redis = createRedis();
  await connectRedis(redis);

  const app = createApp({ dataSource: AppDataSource, redis });
  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'HTTP server listening');
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down gracefully');

    const forceExit = setTimeout(() => {
      logger.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    server.close(async (err) => {
      if (err) logger.error({ err }, 'Error closing HTTP server');
      try {
        if (AppDataSource.isInitialized) await AppDataSource.destroy();
        redis.disconnect();
        logger.info('Shutdown complete');
        process.exit(err ? 1 : 0);
      } catch (closeErr) {
        logger.error({ err: closeErr }, 'Error during shutdown');
        process.exit(1);
      }
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  process.exit(1);
});

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
