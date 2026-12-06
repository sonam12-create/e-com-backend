import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { AppError } from '../shared/app-error.js';

export interface RateLimitResult {
  allowed: boolean;
  /** Requests counted in the current window, including this one if allowed. */
  count: number;
  /** Milliseconds until the oldest counted request leaves the window. */
  resetMs: number;
}

export interface RateLimitStore {
  hit(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

/**
 * Sliding-window log in one atomic Lua script: drop entries older than the window, count,
 * and record this request only if it is under the limit (rejected requests are not
 * counted, so a blocked client recovers once the window slides). Uses the Redis clock so
 * several app instances agree on "now".
 */
const SLIDING_WINDOW = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
local allowed = 0
if count < limit then
  redis.call('ZADD', key, now, ARGV[3])
  count = count + 1
  allowed = 1
end
redis.call('PEXPIRE', key, window)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local reset = window
if oldest[2] then reset = tonumber(oldest[2]) + window - now end
return { allowed, count, reset }
`;

export class RedisRateLimitStore implements RateLimitStore {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'rl:',
  ) {}

  async hit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const [allowed, count, resetMs] = (await this.redis.eval(
      SLIDING_WINDOW,
      1,
      this.prefix + key,
      limit,
      windowMs,
      randomUUID(),
    )) as [number, number, number];
    return { allowed: allowed === 1, count, resetMs: Math.max(0, resetMs) };
  }
}

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitOptions extends RateLimitRule {
  /** Bucket name, part of the Redis key. */
  name: string;
  /** Who is being limited (IP, user id, ...). Return undefined to skip limiting. */
  key: (req: Request) => string | undefined;
}

/**
 * Express middleware. Sets X-RateLimit-Limit / -Remaining / -Reset (seconds until a slot
 * frees up) and answers 429 with Retry-After when over the limit. Fails open: if the store
 * is unreachable the request is let through and a warning is logged.
 */
export function rateLimit(
  store: RateLimitStore,
  logger: Logger,
  options: RateLimitOptions,
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const who = options.key(req);
    if (who === undefined) return next();

    let result: RateLimitResult;
    try {
      result = await store.hit(`${options.name}:${who}`, options.limit, options.windowMs);
    } catch (err) {
      logger.warn(
        { limiter: options.name, err: (err as Error).message },
        'Rate limiter unavailable, failing open',
      );
      return next();
    }

    const resetSeconds = Math.ceil(result.resetMs / 1000);
    res.set({
      'X-RateLimit-Limit': String(options.limit),
      'X-RateLimit-Remaining': String(Math.max(0, options.limit - result.count)),
      'X-RateLimit-Reset': String(resetSeconds),
    });
    if (!result.allowed) {
      res.set('Retry-After', String(Math.max(1, resetSeconds)));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please try again later'));
    }
    next();
  };
}

/** Pass-through used when rate limiting is disabled. */
export const noRateLimit: RequestHandler = (_req, _res, next) => next();
