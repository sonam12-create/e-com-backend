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

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGINS: csv,

    POSTGRES_HOST: z.string().min(1).default('localhost'),
    POSTGRES_PORT: z.coerce.number().int().positive().default(5432),
    POSTGRES_USER: z.string().min(1),
    POSTGRES_PASSWORD: z.string().min(1),
    POSTGRES_DB: z.string().min(1),
    POSTGRES_TEST_DB: z.string().min(1).optional(),

    // Separate secrets: a leaked access-token secret must not compromise refresh tokens.
    ACCESS_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters'),
    REFRESH_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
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
} as const;

export type Env = typeof env;
