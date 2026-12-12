// Runs before every test file: force the test environment (and therefore the test database).
process.env.NODE_ENV = 'test';

// Fixed, test-only token secrets so the suite never depends on (or reads) real secrets.
// dotenv does not override variables that are already set.
process.env.ACCESS_TOKEN_SECRET = 'test-access-secret-0123456789-abcdefghijklmnop';
process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret-0123456789-abcdefghijklmnop';

// Rate limits are off by default; tests/rate-limit.test.ts enables them explicitly.
process.env.RATE_LIMIT_ENABLED = 'false';

// A fixed browser origin for the CORS tests (CI has no .env).
process.env.CORS_ORIGINS = 'http://localhost:5173';
