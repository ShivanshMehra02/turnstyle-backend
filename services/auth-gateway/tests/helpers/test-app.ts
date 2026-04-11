// Test app harness. Used by both unit and integration suites.
//
// We do NOT run sequelize-cli migrations in tests — `sync({force:true})`
// is dramatically faster and the migration files are exercised by
// `db:migrate:status` in the verification step. The tradeoff is that
// the test schema is the model definitions, not the migration output;
// any drift between the two would be a real bug and we'd want it to
// surface in the migration step rather than be papered over here.
//
// Integration tests need a real Postgres reachable at AUTH_DATABASE_URL
// (the same URL the service uses; tests assume the DB is named
// `auth_gateway`, matching the boot guardrail). If the URL is unset,
// the integration suites skip themselves rather than fail noisily.
import type { Express } from 'express';
import sequelize from '../../src/db/sequelize';
import { bootstrapSigningKey, clearActiveKeyCache } from '../../src/lib/keys';
import { resetMailer } from '../../src/lib/mailer';
import { resetRateLimit } from '../../src/middlewares/rate-limit';

// Integration tests are gated on this env var being explicitly set,
// rather than on AUTH_DATABASE_URL being present (which the test
// setup file always populates with a placeholder so env.parse()
// doesn't blow up). Run them with `RUN_INTEGRATION=1 npm test`.
export const hasDb = process.env.RUN_INTEGRATION === '1';
export const describeIfDb = hasDb ? describe : describe.skip;

let app: Express | null = null;

export async function getTestApp(): Promise<Express> {
  if (!app) {
    // Lazy import — buildApp pulls in routes which pull in models;
    // sequelize must already be importable but the schema doesn't
    // need to exist yet.
    const { buildApp } = await import('../../src/app');
    app = buildApp();
  }
  return app;
}

export async function setupSchema(): Promise<void> {
  await sequelize.sync({ force: true });
  clearActiveKeyCache();
  await bootstrapSigningKey();
}

export async function teardownDb(): Promise<void> {
  await sequelize.close();
}

export function resetTestState(): void {
  resetMailer();
  resetRateLimit();
}

export { sequelize };
