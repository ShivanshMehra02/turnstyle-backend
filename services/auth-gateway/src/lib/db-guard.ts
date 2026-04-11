// Boot guardrail. Runs once at startup and refuses to start if
// AUTH_DATABASE_URL points at the wrong database.
//
// Why this is here: auth-gateway is the platform's vendor boundary at
// the *database* level. Its tables (users, sessions, jwks_keys) MUST
// live in their own database (`auth_gateway` by convention) so the
// "swap for real Cognito" property holds and so a leak of one
// service's DB credentials doesn't yield credentials. The cheapest
// way for an ops mistake to defeat that property is mounting a URL
// that points at, say, identity-core's database — Sequelize would
// happily run the migrations and silently scribble auth tables there.
// This check makes that mistake loud and fatal.
import { Sequelize } from 'sequelize-typescript';
import env from '../config/env';

export default async function assertCorrectDatabase(
  sequelize: Sequelize,
): Promise<void> {
  const [rows] = await sequelize.query('SELECT current_database() AS db');
  const actual = (rows as Array<{ db: string }>)[0]?.db;
  if (actual !== env.EXPECTED_DATABASE_NAME) {
    throw new Error(
      `[auth-gateway] refusing to start: connected database is ` +
        `'${actual}' but EXPECTED_DATABASE_NAME is ` +
        `'${env.EXPECTED_DATABASE_NAME}'. Check AUTH_DATABASE_URL. ` +
        `auth-gateway tables MUST live in their own database — see ` +
        `src/lib/db-guard.ts for why.`,
    );
  }
}
