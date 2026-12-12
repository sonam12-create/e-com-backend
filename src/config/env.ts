import 'dotenv/config';
import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Express "trust proxy": false, true, a hop count ("1") or a list like "loopback, 10.0.0.0/8". */
const trustProxy = z
  .string()
  .trim()
  .default('false')
  .transform((v): boolean | number | string =>
    v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v,
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGINS: csv,
    TRUST_PROXY: trustProxy,

    POSTGRES_HOST: z.string().min(1).default('localhost'),
    POSTGRES_PORT: z.coerce.number().int().positive().default(5432),
    POSTGRES_USER: z.string().min(1),
    POSTGRES_PASSWORD: z.string().min(1),
    POSTGRES_DB: z.string().min(1),
    POSTGRES_TEST_DB: z.string().min(1).optional(),
    // TLS to Postgres (hosted databases such as Neon require it). Certificates are verified.
    POSTGRES_SSL: bool.default(false),
    // Connections per process; keep it small on serverless (many short-lived instances).
    POSTGRES_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),

    // Separate secrets: a leaked access-token secret must not compromise refresh tokens.
    ACCESS_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters'),
    REFRESH_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
    // Path of the refresh cookie. "/api/auth" when the API is reached through a /api rewrite.
    REFRESH_COOKIE_PATH: z
      .string()
      .regex(/^\/[A-Za-z0-9/_-]*$/, 'must be a path such as /auth')
      .default('/auth'),

    REDIS_HOST: z.string().min(1).default('localhost'),
    REDIS_PORT: z.coerce.number().int().positive().default(6379),
    REDIS_PASSWORD: z.string().min(1).optional(),
    // TLS to Redis (hosted Redis such as Upstash requires it).
    REDIS_TLS: bool.default(false),
    REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
    REDIS_TEST_DB: z.coerce.number().int().min(0).max(15).default(1),
    CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(300).default(120),
    RATE_LIMIT_ENABLED: bool.default(true),
  })
  .refine((e) => e.ACCESS_TOKEN_SECRET !== e.REFRESH_TOKEN_SECRET, {
    path: ['REFRESH_TOKEN_SECRET'],
    message: 'must differ from ACCESS_TOKEN_SECRET',
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Fail fast at boot. Only variable names and issues are printed, never values.
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  process.stderr.write(`Invalid environment configuration:\n${issues}\n`);
  process.exit(1);
}

const raw = parsed.data;

export const env = {
  ...raw,
  isProduction: raw.NODE_ENV === 'production',
  isTest: raw.NODE_ENV === 'test',
  /** Database actually used by this process: tests get their own database. */
  dbName:
    raw.NODE_ENV === 'test' ? (raw.POSTGRES_TEST_DB ?? `${raw.POSTGRES_DB}_test`) : raw.POSTGRES_DB,
  /** Redis logical database: tests get their own so FLUSHDB never touches dev data. */
  redisDb: raw.NODE_ENV === 'test' ? raw.REDIS_TEST_DB : raw.REDIS_DB,
} as const;

export type Env = typeof env;
