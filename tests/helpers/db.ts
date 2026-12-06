import { AppDataSource } from '../../src/config/data-source.js';

/** Connects to the test database and brings its schema up to date via migrations. */
export async function setupTestDb() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  await AppDataSource.runMigrations({ transaction: 'all' });
  return AppDataSource;
}

/** Reference data inserted by migrations; never wiped between tests. */
const REFERENCE_TABLES = new Set(['roles']);

/** Empties every entity table except reference data (and the migrations table). */
export async function truncateAll(): Promise<void> {
  const tables = AppDataSource.entityMetadatas
    .filter((m) => !REFERENCE_TABLES.has(m.tableName))
    .map((m) => `"${m.tableName}"`)
    .join(', ');
  await AppDataSource.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
}

export async function teardownTestDb(): Promise<void> {
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
}
