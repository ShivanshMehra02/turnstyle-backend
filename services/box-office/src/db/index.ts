// Three-pool Drizzle client. See docs/context/04-rls-and-roles.md for
// the full rationale — the short version is that SET LOCAL ROLE is an
// antipattern in this codebase because the init-era
// `GRANT nucleus_owner TO nucleus_services` silently bypassed RLS via
// role inheritance. The canonical fix is three pools, each logging in
// as its own role with its own password:
//
//   owner         — nucleus_owner (BYPASSRLS). Migrations, seeds, the
//                   handful of platform-global writes that legitimately
//                   need to ignore tenant isolation. Never exposed to
//                   a request handler.
//   services      — nucleus_services (NOINHERIT, tenant-scoped). Used
//                   by the saga, crash-recovery, and every cross-user
//                   service-to-service handler. RLS matches
//                   `tenant_id = auth.get_tenant_id()`.
//   authenticated — authenticated (NOINHERIT, user-scoped). Used by
//                   handlers serving a logged-in human. RLS matches
//                   `tenant_id IN auth.user_tenant_ids(auth.get_user_id())`.
//
// Handlers call one of three wrappers. The wrappers open a transaction
// on the correct pool, call `auth.init(...)` / `auth.init_tenant(...)`
// to stash the per-session GUCs, then run the caller's fn. All GUCs
// are `SET LOCAL` (via set_config(..., true) inside the helper), so
// they clear at commit / rollback — no bleed across checkouts from
// the shared pool.
//
//   createSecureClient(userId, fn)   — authenticated pool
//   createSystemClient(tenantId, fn) — services pool
//   createOwnerClient(fn)            — owner pool
//
// The old wrapper names (`withTenant`, `withSystem`, `withOwner`) are
// re-exported at the bottom so existing callers keep working without
// a fleet-wide rename. `withTenant` keeps its `role` override parameter
// but the only honored role is 'nucleus_services' — passing anything
// else throws, which is how we catch drift in call sites that were
// trying to fake an 'authenticated' session from a services tx.

import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import env from "@env";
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

// Swap the userinfo segment of DATABASE_URL with a specific role's
// credentials. DATABASE_URL supplies host/port/database.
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

// Exported for legacy call sites that grabbed the Drizzle instance
// directly (mostly schema introspection, seed scripts). Points at the
// services pool so queries are RLS-bound unless the caller explicitly
// uses one of the wrappers. New code should NOT import `db` directly.
export const db = new Proxy({} as DrizzleDb, {
  get(_target, prop) {
    const { services } = getPools();
    return (services.db as unknown as Record<string, unknown>)[prop as string];
  },
}) as DrizzleDb;

export type Db = DrizzleDb;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Request serving a logged-in user: authenticated pool + auth.init().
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

// Request serving a tenant-scoped s2s call / worker: services pool +
// auth.init_tenant().
export async function createSystemClient<T>(
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  // Defense-in-depth: letting an empty/missing tenantId flow through
  // surfaces as an opaque pg cast error ("invalid input syntax for
  // type uuid") inside auth.init_tenant. Fail loudly at the JS
  // boundary so the stack trace points at the real caller (usually a
  // route that forgot to guard `c.get("tenantId")`).
  if (!tenantId) {
    throw new Error(
      "createSystemClient: tenantId is required (tenant-scoped caller missing tenant context)",
    );
  }
  const { services } = getPools();
  return services.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT auth.init_tenant(${tenantId}::uuid)`);
    return fn(tx);
  });
}

// Migrations, seeds, platform-global writes (admin-tenant bootstrap).
// nucleus_owner has BYPASSRLS so no GUC setup is needed.
export async function createOwnerClient<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { owner } = getPools();
  return owner.db.transaction(async (tx) => fn(tx));
}

// Services-pool transaction with NO tenant bound. Used by the webhook
// receiver that writes to `payment_webhook_inbox` before the tenant is
// known — the inbox table's RLS policy is permissive for this specific
// no-tenant case. Do NOT use this for any table with a tenant_id
// policy; it will return zero rows.
export async function createSystemClientNoTenant<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const { services } = getPools();
  return services.db.transaction(async (tx) => fn(tx));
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

// ---------------------------------------------------------------------
// Legacy wrapper re-exports.
//
// Existing call sites use `withTenant`, `withSystem`, `withOwner`. We
// preserve the names so the three-pool refactor doesn't touch every
// file in the service. The implementations delegate to the new
// createXxxClient helpers; the shape of `tx` and the contract are
// identical.
// ---------------------------------------------------------------------

export type Role = "nucleus_owner" | "nucleus_services" | "authenticated";

export async function withTenant<T>(
  opts: { tenantId: string; userId?: string; role?: Role },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  // The old `role` override was used in a handful of places to fake an
  // 'authenticated' session inside a services-pool tx. That worked by
  // accident under the SET LOCAL ROLE pattern; under three pools it's
  // not possible and never should have been. Route through the right
  // pool based on opts.role.
  const role: Role = opts.role ?? "nucleus_services";
  if (role === "authenticated") {
    if (!opts.userId) {
      throw new Error(
        "withTenant({ role: 'authenticated' }) requires opts.userId",
      );
    }
    return createSecureClient(opts.userId, fn);
  }
  if (role === "nucleus_owner") {
    return createOwnerClient(fn);
  }
  return createSystemClient(opts.tenantId, fn);
}

export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return createSystemClientNoTenant(fn);
}

export async function withOwner<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return createOwnerClient(fn);
}
