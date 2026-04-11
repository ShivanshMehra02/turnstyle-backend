// Shared helpers for the integration suites. Each suite imports
// `setupIntegration()` in beforeAll and `teardownIntegration()` in
// afterAll. The schema is sync'd once per suite (force:true) which
// is fast enough that we don't need a per-test transaction wrapper.
import type { Express } from 'express';
import { resetTestState, sequelize, setupSchema } from './test-app';

export { describeIfDb, hasDb, sequelize } from './test-app';

let cachedApp: Express | null = null;

export async function setupIntegration(): Promise<Express> {
  await setupSchema();
  if (!cachedApp) {
    const { buildApp } = await import('../../src/app');
    cachedApp = buildApp();
  }
  resetTestState();
  return cachedApp;
}

export async function teardownIntegration(): Promise<void> {
  // Intentionally NOT closing sequelize here. The Sequelize instance is
  // a process-wide singleton imported from src/db/sequelize.ts — jest
  // may schedule another integration test file in the same worker
  // after this one finishes, and `setupIntegration` in that next suite
  // would call `sync({force:true})` on a closed connection, producing
  // sporadic "socket hang up" failures (the schema call passes but the
  // first HTTP request on the re-cached app hits a dead connection).
  // jest's --forceExit flag handles process cleanup at the end.
  cachedApp = null;
}

export async function truncateAll(): Promise<void> {
  await sequelize.query(
    'TRUNCATE TABLE password_reset_tokens, sessions, users RESTART IDENTITY CASCADE',
  );
}
