/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  roots: ['<rootDir>/src', '<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/setup-env.ts'],
  moduleNameMapper: {
    '^@scalar/express-api-reference$': '<rootDir>/tests/mocks/scalar-express-api-reference.ts',
    '^@env$': '<rootDir>/src/config/env.ts',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
