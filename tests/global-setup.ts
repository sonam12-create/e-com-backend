import 'dotenv/config';
import pg from 'pg';

/** Creates the separate test database once, if it does not exist yet. */
export default async function globalSetup(): Promise<void> {
  process.env.NODE_ENV = 'test';
  const testDb = process.env.POSTGRES_TEST_DB ?? `${process.env.POSTGRES_DB}_test`;

  const client = new pg.Client({
    host: process.env.POSTGRES_HOST ?? 'localhost',
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: 'postgres',
  });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      testDb,
    ]);
    if (!rowCount) {
      // Identifiers cannot be parameterised; escape it with the driver's helper.
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(testDb)}`);
    }
  } finally {
    await client.end();
  }
}
