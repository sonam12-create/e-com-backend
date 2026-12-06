import 'reflect-metadata';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { env } from './env.js';
import { entities } from '../entities/index.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

/**
 * Single DataSource used by the app, the TypeORM CLI and the seed script.
 * `synchronize` is always false: the schema is owned by migrations.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  host: env.POSTGRES_HOST,
  port: env.POSTGRES_PORT,
  username: env.POSTGRES_USER,
  password: env.POSTGRES_PASSWORD,
  database: env.dbName,
  synchronize: false,
  logging: false,
  namingStrategy: new SnakeNamingStrategy(),
  // Built-in gen_random_uuid() (PG 13+); no uuid-ossp extension needed.
  uuidExtension: 'pgcrypto',
  entities,
  migrations: [path.join(import.meta.dirname, '..', 'migrations', '*.{ts,js}').replace(/\\/g, '/')],
  migrationsTableName: 'migrations',
});
