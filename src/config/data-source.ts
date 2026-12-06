import 'reflect-metadata';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { env } from './env.js';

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
  entities: [path.join(import.meta.dirname, '..', 'entities', '*.{ts,js}')],
  migrations: [path.join(import.meta.dirname, '..', 'migrations', '*.{ts,js}')],
});
