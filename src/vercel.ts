import 'reflect-metadata';
// Explicit import so Vercel's file tracing bundles the driver TypeORM loads at runtime.
import 'pg';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { AppDataSource } from './config/data-source.js';
import { connectRedis, createRedis } from './config/redis.js';
import { createApp } from './app.js';
import { logger } from './shared/logger.js';

/**
 * Serverless entry (Vercel). One instance handles many requests, so the database pool,
 * the Redis client and the app are created once per instance, on the first request.
 * No listen() and no signal handling: the platform owns the process.
 */
let ready: Promise<Express> | undefined;

async function init(): Promise<Express> {
  await AppDataSource.initialize();
  const redis = createRedis();
  await connectRedis(redis);
  logger.info('Serverless instance ready');
  return createApp({ dataSource: AppDataSource, redis });
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  ready ??= init().catch((err: unknown) => {
    // Let the next request try again instead of caching the failure.
    ready = undefined;
    throw err;
  });

  let app: Express;
  try {
    app = await ready;
  } catch (err) {
    logger.error({ err }, 'Failed to initialise');
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(
      JSON.stringify({
        error: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable' },
      }),
    );
    return;
  }
  app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
}
