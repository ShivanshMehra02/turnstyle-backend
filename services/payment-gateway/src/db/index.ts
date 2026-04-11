// Three-pool Drizzle client. See docs/context/04-rls-and-roles.md.
//
// payment-gateway has no tenant concept (vendor boundary) — its
// database has no `tenant_id` columns and no RLS beyond basic role
// grants. The three-pool shape still applies for consistency and so
// `make db-smoke` can exercise it the same way as every other
// service: one pool per role, each logging in directly with its own
// credentials. The only runtime pool actually exercised by HTTP
// routes and workers is `services`; `owner` is used by setup scripts
// and seeds; `authenticated` is constructed for symmetry but never
// actually used.

import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import env from "@env";
import * as schema from "./schema";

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
    prepare: false,
    onnotice: () => {},
  });
  return { sql: client, db: drizzle(client, { schema }) };
}

// Lazy singletons so `closeDb()` can reset the connection state
// between test files in the same bun-test process.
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

export type DB = DrizzleDb;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };

// Legacy alias used by a handful of direct-db readers (intent lookup,
// reconciliation). Points at the services pool so calls are at least
// scoped to nucleus_services privileges.
export function getDb(): DrizzleDb {
  return getPools().services.db;
}

// ---------------------------------------------------------------------
// Three-pool wrappers (canonical).
// ---------------------------------------------------------------------

// payment-gateway has no tenant_id, so createSystemClient does not set
// `app.tenant_id` — it just opens a tx on the services pool.
export async function createSystemClient<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { services } = getPools();
  return services.db.transaction(async (tx) => fn(tx));
}

export async function createOwnerClient<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { owner } = getPools();
  return owner.db.transaction(async (tx) => fn(tx));
}

// ---------------------------------------------------------------------
// Legacy wrapper re-exports — preserve `withSystem` / `withOwner` so
// every HTTP route, worker, and test fixture keeps compiling.
// ---------------------------------------------------------------------

export type Role = "nucleus_owner" | "nucleus_services";

export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return createSystemClient(fn);
}

export async function withOwner<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return createOwnerClient(fn);
}

export async function closeDb(): Promise<void> {
  if (!pools) return;
  await Promise.all([
    pools.owner.sql.end({ timeout: 5 }),
    pools.services.sql.end({ timeout: 5 }),
    pools.authenticated.sql.end({ timeout: 5 }),
  ]);
  pools = null;
}
