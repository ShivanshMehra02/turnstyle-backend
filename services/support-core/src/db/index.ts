// Three-pool Drizzle client. See docs/context/04-rls-and-roles.md for
// the rationale. Three pools, three roles, three passwords — no SET
// ROLE anywhere.
//
//   owner         — nucleus_owner (BYPASSRLS). Migrations, setup
//                   scripts, admin-tenant bootstrap. Never exposed to
//                   request handlers.
//   services      — nucleus_services (NOINHERIT, tenant-scoped). Used
//                   by the gRPC handlers and the SLA sweeper. RLS
//                   matches `tenant_id = auth.get_tenant_id()`.
//   authenticated — authenticated (NOINHERIT, user-scoped). Support-
//                   core does not currently serve authenticated-user
//                   requests directly — its HTTP surface is the
//                   internal one backing box-office — but the pool
//                   exists for symmetry and future use.
//
// The three wrapper names from the post-bootstrap pass
// (`withRequestContext`, `withSystemContext`,
// `withTenantBoundSystemContext`) are preserved as re-exports so
// every query file stays unchanged. The implementations now route
// through the correct pool instead of trying to pivot a single pool
// via SET LOCAL ROLE (which was a silent RLS bypass).

import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import env from "../config/env";
import * as schema from "./schema";

type Sql = ReturnType<typeof postgres>;
type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

interface Pool {
  sql: Sql;
  db: DrizzleDb;
}

interface Pools {
  owner: Pool;
  services: Pool;
  authenticated: Pool;
}

function buildUrl(role: string, password: string): string {
  const u = new URL(env.DATABASE_URL);
  u.username = role;
  u.password = password;
  return u.toString();
}

function makePool(role: string, password: string): Pool {
  const client = postgres(buildUrl(role, password), {
    max: 10,
    idle_timeout: 20,
    prepare: false,
    onnotice: () => {},
  });
  return { sql: client, db: drizzle(client, { schema }) };
}

let pools: Pools | null = null;

function getPools(): Pools {
  if (pools) return pools;
  pools = {
    owner: makePool("nucleus_owner", env.NUCLEUS_OWNER_PASSWORD),
    services: makePool("nucleus_services", env.NUCLEUS_SERVICES_PASSWORD),
    authenticated: makePool("authenticated", env.AUTHENTICATED_PASSWORD),
  };
  return pools;
}

// Legacy export. Points at the services pool so any direct `db.*`
// call (there shouldn't be any in new code) runs under RLS. New
// query helpers MUST take a `tx` argument from the wrappers below.
export const db = new Proxy({} as DrizzleDb, {
  get(_target, prop) {
    const { services } = getPools();
    return (services.db as unknown as Record<string, unknown>)[prop as string];
  },
}) as DrizzleDb;

export type Db = DrizzleDb;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface RlsContext {
  tenantId: string;
  /** Stable user id (uuid) when the actor is a user; null for service principals. */
  actorUserId: string | null;
}

// ---------------------------------------------------------------------
// createSecureClient / createSystemClient / createOwnerClient — the
// canonical three-pool wrappers. Used by new code.
// ---------------------------------------------------------------------

export async function createSecureClient<T>(
  userId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { authenticated } = getPools();
  return authenticated.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT auth.init(${userId}::uuid)`);
    return fn(tx);
  });
}

export async function createSystemClient<T>(
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { services } = getPools();
  return services.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT auth.init_tenant(${tenantId}::uuid)`);
    return fn(tx);
  });
}

export async function createOwnerClient<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { owner } = getPools();
  return owner.db.transaction(async (tx) => fn(tx));
}

// ---------------------------------------------------------------------
// Legacy wrapper re-exports.
//
// Every query file under src/db/queries/ and every gRPC handler uses
// these names. We preserve them verbatim so the three-pool refactor
// doesn't touch any call site.
// ---------------------------------------------------------------------

/**
 * Run `fn` inside a transaction with tenant + actor context bound for
 * the nucleus_services pool. The per-tenant RLS policies fire against
 * `app.tenant_id`. If an actor user id is present it's stashed in
 * `app.user_id` too (used by audit trails and the system_scan
 * policies), but the tenant lookup is what drives RLS.
 */
export async function withRequestContext<T>(
  ctx: RlsContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { services } = getPools();
  return services.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT auth.init_tenant(${ctx.tenantId}::uuid)`);
    if (ctx.actorUserId) {
      await tx.execute(
        sql`SELECT set_config('app.user_id', ${ctx.actorUserId}, true)`,
      );
    }
    return fn(tx);
  });
}

/**
 * Cross-tenant SELECT-only transaction on the services pool. Sets
 * `app.system_scan = 1` inside the tx so the permissive
 * `*_system_scan` policies (see
 * 004-helpers-and-grants/002_system_scan_policies.sql) widen
 * visibility for the duration of the transaction. WITH CHECK clauses
 * are NOT widened — writes still require per-tenant binding via
 * `withRequestContext`.
 */
export async function withSystemContext<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { services } = getPools();
  return services.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.system_scan', '1', true)`);
    return fn(tx);
  });
}

/**
 * Sync-receiver transaction. Binds `app.tenant_id` to the value
 * carried in the incoming proto so the per-tenant WITH CHECK clauses
 * fire against the right value. This is the enforcement that stops a
 * misrouted sync push from writing to the wrong tenant.
 */
export async function withTenantBoundSystemContext<T>(
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return createSystemClient(tenantId, fn);
}

/** Close all pools — called on graceful shutdown from src/index.ts. */
export async function closeDb(): Promise<void> {
  if (!pools) return;
  await Promise.all([
    pools.owner.sql.end({ timeout: 5 }),
    pools.services.sql.end({ timeout: 5 }),
    pools.authenticated.sql.end({ timeout: 5 }),
  ]);
  pools = null;
}
