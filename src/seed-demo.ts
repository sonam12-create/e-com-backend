import 'reflect-metadata';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { AppDataSource } from './config/data-source.js';
import { env } from './config/env.js';
import { createRedis } from './config/redis.js';
import { BCRYPT_ROUNDS } from './shared/constants.js';
import { CacheNamespace, cacheKeys } from './shared/cache/cache-keys.js';
import { RedisCacheService } from './shared/cache/redis-cache.service.js';
import { logger } from './shared/logger.js';
import { DEMO_EMAIL_DOMAIN, hasDemoData, resetDemo, seedDemo } from './seeds/demo-data.js';

/**
 * Bulk demo data for the UI (development only):
 *   npm run seed:demo                     # 1000 users and related data
 *   npm run seed:demo -- --users=200      # another size
 *   npm run seed:demo -- --reset          # remove demo data, then seed again
 *   npm run seed:demo -- --reset-only     # only remove demo data
 * Every demo account is <name>@demo.example.com and logs in with DEMO_USER_PASSWORD.
 */
const args = z
  .object({
    users: z.coerce.number().int().min(1).max(20_000).default(1000),
    reset: z.boolean().default(false),
    resetOnly: z.boolean().default(false),
    seed: z.coerce.number().int().default(2026),
  })
  .parse(
    Object.fromEntries(
      process.argv.slice(2).map((arg) => {
        const [key, value] = arg.replace(/^--/, '').split('=');
        const name = key!.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
        return [name, value ?? true];
      }),
    ),
  );

async function main(): Promise<void> {
  if (env.isProduction) throw new Error('Refusing to load demo data with NODE_ENV=production');

  await AppDataSource.initialize();
  if (args.reset || args.resetOnly) {
    await resetDemo(AppDataSource);
    logger.info({ domain: DEMO_EMAIL_DOMAIN }, 'Demo data removed');
  }

  if (!args.resetOnly) {
    if (await hasDemoData(AppDataSource)) {
      throw new Error('Demo data already exists: run with --reset to replace it');
    }
    const { DEMO_USER_PASSWORD } = z
      .object({
        DEMO_USER_PASSWORD: z.string().min(8, 'DEMO_USER_PASSWORD (min 8 chars) is required'),
      })
      .parse(process.env);
    const started = Date.now();
    const summary = await seedDemo(AppDataSource, {
      users: args.users,
      seed: args.seed,
      passwordHash: await bcrypt.hash(DEMO_USER_PASSWORD, BCRYPT_ROUNDS),
    });
    logger.info({ ...summary, ms: Date.now() - started }, 'Demo data seeded');
  }

  await clearApiCache();
}

/** The running API caches product and category reads; make it see the new data at once. */
async function clearApiCache(): Promise<void> {
  const redis = createRedis();
  try {
    await redis.connect();
    const cache = new RedisCacheService(redis, logger, { prefix: 'cache:', defaultTtlSeconds: 60 });
    await cache.delByPrefix(cacheKeys.productPrefix);
    await cache.delByPrefix('category:');
    await cache.bumpVersion(CacheNamespace.PRODUCTS, CacheNamespace.CATEGORIES);
  } catch {
    logger.warn('Redis unavailable: cached lists refresh within CACHE_TTL_SECONDS');
  } finally {
    redis.disconnect();
  }
}

main()
  .catch((err) => {
    logger.error(
      { err: err instanceof z.ZodError ? z.prettifyError(err) : err },
      'Demo seed failed',
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  });
