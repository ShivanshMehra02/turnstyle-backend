import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Cross-service e2e is inherently slow. 5 minute hard cap per
    // test, 10 minute total budget for the suite (enforced by CI).
    testTimeout: 5 * 60_000,
    hookTimeout: 60_000,
    // Real services share state through the DB, so run scenarios
    // serially. Each test is responsible for resetting the rows it
    // touches via tests/e2e/helpers/reset.ts.
    fileParallelism: false,
    sequence: { concurrent: false },
    globals: true,
    include: ['**/*.test.ts'],
  },
});
