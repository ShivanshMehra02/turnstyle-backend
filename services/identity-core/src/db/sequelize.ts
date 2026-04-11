// Single Sequelize instance logging in as nucleus_services.
//
// Identity-core is one of two Sequelize services (the other is
// fulfillment-core). The canonical three-pool pattern adopted by the
// Drizzle services cannot be implemented here cleanly:
// `sequelize-typescript` registers models on a single Sequelize
// instance (the decorator metadata mutates the class prototype, so
// the same model class can't be attached to two instances).
//
// Instead, identity-core runs a single pool as nucleus_services and
// uses `SET LOCAL ROLE nucleus_owner` inside `withOwnerTxn` to
// escalate for platform-global writes. This is documented in
// infra/postgres/init/01-roles.sql and docs/context/04-rls-and-roles.md
// as the Sequelize escape hatch. Safety is preserved because:
//
//   * nucleus_services is NOINHERIT — a query without SET ROLE runs
//     with only its direct grants and hits RLS.
//   * nucleus_owner is BYPASSRLS — when SET ROLE is active, the
//     query intentionally bypasses RLS.
//   * SET LOCAL ROLE is scoped to the transaction and auto-reverts.
//   * Every call site is greppable (session.ts → withOwnerTxn).
//
// `make db-smoke` will catch any regression that accidentally
// exposes cross-tenant data via a non-escalated query.

import { Sequelize } from 'sequelize-typescript';
import env from '@env';
import * as models from '@/models';

// Integration tests run against the real dev DB (identity_core) which
// db-migrate-all has already migrated and db-smoke has already
// validated. There is no separate _test database in the cluster bootstrap
// — that convention was dropped when we moved to the three-pool model
// and adopted `make test-all-cold` as the canonical pre-merge gate.
// Tests that need isolation go through resetDb() between cases.

// Runtime pool logs in as nucleus_services. The DB_USERNAME /
// DB_PASSWORD env vars are kept for the Sequelize CLI (which reads
// src/config/sequelize.js via .sequelizerc), but the runtime
// intentionally ignores them and uses the explicit role name + the
// three-role password it reads from env.
const sequelize = new Sequelize({
  dialect: 'postgres',
  host: env.DB_HOST,
  port: env.DB_PORT,
  database: env.DB_NAME,
  username: 'nucleus_services',
  password: env.NUCLEUS_SERVICES_PASSWORD,
  logging: false,
  models: Object.values(models) as any,
  pool: { max: 10, min: 0, idle: 10000 },
});

export default sequelize;
