import type { Redis } from 'ioredis';
import { AppDataSource } from '../../src/config/data-source.js';
import { createRedis } from '../../src/config/redis.js';

let redis: Redis | undefined;

/** Connects to the test database and brings its schema up to date via migrations. */
export async function setupTestDb() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  await AppDataSource.runMigrations({ transaction: 'all' });
  return AppDataSource;
}

/** Redis client on the test logical database (REDIS_TEST_DB, default 1). */
export async function testRedis(): Promise<Redis> {
  if (!redis) {
    redis = createRedis();
    await redis.connect();
  }
  return redis;
}

/** Reference data inserted by migrations; never wiped between tests. */
const REFERENCE_TABLES = new Set(['roles']);

/** Empties every entity table except reference data, and the test Redis database. */
export async function truncateAll(): Promise<void> {
  const tables = AppDataSource.entityMetadatas
    .filter((m) => !REFERENCE_TABLES.has(m.tableName))
    .map((m) => `"${m.tableName}"`)
    .join(', ');
  await AppDataSource.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
  // Only ever the test logical database, never the one the dev server uses.
  if (redis) await redis.flushdb();
}

export async function teardownTestDb(): Promise<void> {
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
  if (redis) {
    await redis.quit();
    redis = undefined;
  }
}
