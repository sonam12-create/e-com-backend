import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from '../shared/logger.js';

/**
 * Creates the single Redis client. It is injected into the cache, rate limiter and
 * idempotency store; no service imports it directly.
 *
 * Commands fail fast instead of queueing while disconnected (`enableOfflineQueue: false`),
 * so callers can fail open (cache, rate limiter) when Redis is down. Reconnects in the
 * background with a capped backoff.
 */
export function createRedis(): Redis {
  const redis = new Redis({
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD,
    db: env.redisDb,
    // SNI needs the host name; certificates are verified.
    tls: env.REDIS_TLS ? { servername: env.REDIS_HOST } : undefined,
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });

  let warned = false;
  redis.on('error', (err) => {
    // Avoid flooding the log while reconnecting.
    if (!warned) logger.warn({ err: err.message }, 'Redis connection error');
    warned = true;
  });
  redis.on('ready', () => {
    warned = false;
    logger.info({ db: env.redisDb }, 'Redis connected');
  });
  return redis;
}

/** Connects, but never blocks boot on Redis: the app fails open while it is down. */
export async function connectRedis(redis: Redis): Promise<void> {
  try {
    await redis.connect();
  } catch (err) {
    logger.warn(
      { err: (err as Error).message },
      'Redis unavailable at boot, continuing without it',
    );
  }
}
