import base from './jest.config.js';

/** npm run test:race: only the concurrency proof tests. */
export default {
  ...base,
  roots: ['<rootDir>/tests/race'],
  testPathIgnorePatterns: ['/node_modules/'],
  testTimeout: 60000,
};
