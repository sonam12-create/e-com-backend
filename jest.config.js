/** @type {import('jest').Config} */
const config = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  // The concurrency proofs are slower; they run with `npm run test:race`.
  testPathIgnorePatterns: ['/node_modules/', '/tests/race/'],
  extensionsToTreatAsEsm: ['.ts'],
  // Source uses ESM-style `.js` import specifiers; map them back to the `.ts` files.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true, tsconfig: 'tsconfig.test.json' }],
  },
  setupFiles: ['<rootDir>/tests/setup-env.ts'],
  globalSetup: '<rootDir>/tests/global-setup.ts',
  testTimeout: 20000,
};

export default config;
