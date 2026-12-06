// Runs before every test file: force the test environment (and therefore the test database).
process.env.NODE_ENV = 'test';

// Fixed, test-only token secrets so the suite never depends on (or reads) real secrets.
// dotenv does not override variables that are already set.
process.env.ACCESS_TOKEN_SECRET = 'test-access-secret-0123456789-abcdefghijklmnop';
process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret-0123456789-abcdefghijklmnop';
