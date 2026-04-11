// auth-gateway entrypoint.
//
// Vendor boundary service. Stand-in for AWS Cognito. Issues JWTs,
// serves JWKS, manages credential state. REST only. Postgres for
// storage via Sequelize. No gRPC.
//
// Boot sequence:
//   1. Load env (zod-validated in src/config/env.ts).
//   2. Authenticate the Sequelize connection.
//   3. Run the database guardrail (src/lib/db-guard.ts) — refuse to
//      start if AUTH_DATABASE_URL points at a database other than the
//      configured EXPECTED_DATABASE_NAME. Cheap protection against an
//      ops mistake silently scribbling auth tables into a sibling DB.
//   4. Bootstrap the JWT signing key from the env JWT_PRIVATE_KEY_PEM
//      if no active row exists in jwks_keys yet.
//   5. Build the Express app and listen.
//
// Migrations are NOT auto-run on boot. Run `npm run db:migrate` like
// every other Sequelize service in the platform.
import 'reflect-metadata';
import env from './config/env';
import sequelize from './db/sequelize';
import { buildApp } from './app';
import assertCorrectDatabase from './lib/db-guard';
import { bootstrapSigningKey } from './lib/keys';
import logger from './lib/logger';

async function main(): Promise<void> {
  await sequelize.authenticate();
  await assertCorrectDatabase(sequelize);
  await bootstrapSigningKey();

  const app = buildApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, '[auth-gateway] ready');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, '[auth-gateway] shutting down');
    server.close(async () => {
      await sequelize.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, '[auth-gateway] failed to start');
  process.exit(1);
});
