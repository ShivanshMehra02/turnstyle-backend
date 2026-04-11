// Test DB helpers.
//
// We require a real Postgres for any test that touches a query — the
// shared preamble is unambiguous about that. The first time a suite
// imports this module we:
//   1. Connect as the configured user (which the bootstrap script has
//      already promoted to nucleus_owner).
//   2. Bypass the connection-wrapper guard (we are about to run
//      privileged DDL — sequelize.sync would fail under the guard).
//   3. Truncate every table that fulfillment-core owns + projections,
//      restoring identity sequences and cascading FKs. We do NOT drop
//      and recreate — migrations have already shaped the schema and
//      reapplying RLS is expensive.
//
// Tests that need a fresh slate per case call `resetSchema()` in
// beforeEach. Tests that share state across cases just call it once.
//
// If Postgres is unreachable, every test that imports this file will
// be marked skipped with a clear reason — the suite will not pretend
// to pass against a mock.

import { Sequelize } from "sequelize";
// `pg` ships without bundled types in this service's deps. The
// runtime sequelize stack already pulls it in transitively, so we
// load Client via require to skip the missing-types compile error
// and avoid adding @types/pg as a new dependency for one test util.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Client } = require("pg") as { Client: new (cfg: any) => any };
import {
  sequelize,
  withRequestContext,
  __unsafeBypassGuard,
} from "../../src/db";
import env from "../../src/config/env";

let connected = false;
export let dbAvailable = false;
export let dbSkipReason = "";

// Privileged side-door for privileged DDL/DML in tests. The runtime
// Sequelize pool logs in as nucleus_services which does NOT own the
// tables — TRUNCATE / INSERT tenants / etc. need the owner role.
// sequelize-typescript cannot host two instances on one model set, so
// we use a raw pg Client for the handful of privileged test ops
// (resetSchema + seed*). Production paths must never touch this.
async function runAsOwner(sql: string, params?: any[]): Promise<void> {
  const client = new Client({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: "nucleus_owner",
    password: env.NUCLEUS_OWNER_PASSWORD,
    database: env.DB_NAME,
  });
  await client.connect();
  try {
    await client.query(sql, params);
  } finally {
    await client.end();
  }
}

// Public side door for tests that need an RLS-bypassing readback —
// e.g., asserting row counts after a write. Tables are owned by
// nucleus_owner (BYPASSRLS); the runtime sequelize pool is
// nucleus_services and would silently return [] without an
// app.tenant_id GUC set.
export async function queryAsOwner<T = any>(
  sql: string,
  params?: any[]
): Promise<T[]> {
  const client = new Client({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: "nucleus_owner",
    password: env.NUCLEUS_OWNER_PASSWORD,
    database: env.DB_NAME,
  });
  await client.connect();
  try {
    const res = await client.query(sql, params);
    return res.rows as T[];
  } finally {
    await client.end();
  }
}

export async function ensureDb(): Promise<boolean> {
  if (connected) return dbAvailable;
  connected = true;
  try {
    // authenticate() issues `SELECT 1+1 AS result` outside any user
    // request context — it would otherwise trip the connection-wrapper
    // guard installed by src/db/index.ts. Bypass explicitly so the
    // connectivity check doesn't masquerade as "DB unreachable".
    await __unsafeBypassGuard(async () => {
      await (sequelize as unknown as Sequelize).authenticate();
    });
    dbAvailable = true;
  } catch (err) {
    dbAvailable = false;
    dbSkipReason = `postgres unreachable: ${(err as Error).message}`;
    // eslint-disable-next-line no-console
    console.warn(`[tests] ${dbSkipReason} — DB-backed tests will be skipped`);
  }
  return dbAvailable;
}

export const TENANT_A = "11111111-1111-1111-1111-111111111111";
export const TENANT_B = "22222222-2222-2222-2222-222222222222";

const TABLES_IN_FK_ORDER = [
  "ticket_redemptions",
  "tickets",
  "hold_items",
  "holds",
  "event_seats",
  "event_tier_inventory",
  "event_inventory",
  "idempotency_keys",
  "buyers",
  "tenants",
];

export async function resetSchema(): Promise<void> {
  if (!dbAvailable) return;
  await runAsOwner(
    `TRUNCATE ${TABLES_IN_FK_ORDER.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`
  );
}

export async function seedTenants(): Promise<void> {
  await runAsOwner(
    `INSERT INTO tenants (id, name, status, version, created_at, updated_at)
     VALUES
       ($1, 'tenant-a', 'active', 1, NOW(), NOW()),
       ($2, 'tenant-b', 'active', 1, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [TENANT_A, TENANT_B]
  );
}

export async function seedBuyer(buyerId: string, email: string): Promise<void> {
  // Cast both placeholders to text — re-using $1 for two columns of
  // different declared types (uuid id, text auth_id) trips
  // "inconsistent types deduced for parameter $1" otherwise.
  await runAsOwner(
    `INSERT INTO buyers (id, email, auth_id, version, created_at, updated_at)
     VALUES ($1::uuid, $2, $1::text, 1, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [buyerId, email]
  );
}

/**
 * Convenience: open a tenant-scoped transaction with the GUCs set.
 * Tests get back the transaction so they can pass it to query
 * functions exactly like the real handlers do.
 */
export function inTenant<T>(
  tenantId: string,
  fn: Parameters<typeof withRequestContext<T>>[1]
): Promise<T> {
  return withRequestContext<T>({ tenantId, userId: tenantId }, fn);
}

export { sequelize };
