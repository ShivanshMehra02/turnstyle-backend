// Test helpers around the DB.
//
// Two pools, on purpose:
//
//   `dbApp` — connects via env.DATABASE_URL (the runtime role,
//     `nucleus_services`). Test bodies that exercise real handler code go
//     through `withRequestContext` which uses the same pool, so RLS
//     enforcement is identical to production.
//
//   `dbOwner` — connects via env.OWNER_DATABASE_URL (the migration role,
//     `nucleus_owner`). Used ONLY by `seedTenant` / `seedUser` /
//     `deleteTenantData`, never inside a test body. Owner bypasses RLS,
//     which is exactly what fixture lifecycle needs (insert before any
//     tenant context exists, bulk-delete cross-tenant for cleanup) and
//     exactly what RLS-asserting tests must NEVER do. The post-bootstrap
//     preamble is unambiguous about this — see tests/setup.ts for the
//     belt-and-braces refusal to boot a runtime pool against owner.
//
// Tests still each insert against a unique tenant id and clean up after
// themselves. The dual-pool split is about who runs the cleanup, not
// about transaction nesting.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import env from "../../src/config/env";
import { db } from "../../src/db";

if (!env.OWNER_DATABASE_URL) {
  throw new Error(
    "[tests/helpers/db] OWNER_DATABASE_URL is required for fixture lifecycle. " +
      "Set it in .env.test (it should point at nucleus_owner).",
  );
}

const ownerClient = postgres(env.OWNER_DATABASE_URL, {
  max: 4,
  idle_timeout: 20,
  onnotice: () => {},
});
export const dbOwner = drizzle(ownerClient);

export function newTenantId(): string {
  return randomUUID();
}

export async function seedTenant(tenantId: string, name = "test-tenant"): Promise<void> {
  await dbOwner.execute(sql`
    INSERT INTO tenants (id, name, status, version)
    VALUES (${tenantId}, ${`${name}-${tenantId.slice(0, 8)}`}, 'active', 1)
    ON CONFLICT (id) DO NOTHING
  `);
}

export async function seedUser(
  tenantId: string,
  userId = randomUUID(),
): Promise<string> {
  await dbOwner.execute(sql`
    INSERT INTO users (id, tenant_id, email, name, auth_id, role, version)
    VALUES (${userId}, ${tenantId}, ${`u-${userId}@test.local`}, 'Test User', ${`auth|${userId}`}, 'agent', 1)
    ON CONFLICT (id) DO NOTHING
  `);
  return userId;
}

export async function deleteTenantData(tenantId: string): Promise<void> {
  // Owner connection bypasses RLS — exactly what cleanup needs. Order matters
  // for FK reasons: events/comments → tickets → counters → users → tenants.
  await dbOwner.execute(sql`DELETE FROM ticket_events WHERE tenant_id = ${tenantId}`);
  await dbOwner.execute(sql`DELETE FROM ticket_comments WHERE tenant_id = ${tenantId}`);
  await dbOwner.execute(sql`DELETE FROM tickets WHERE tenant_id = ${tenantId}`);
  await dbOwner.execute(sql`DELETE FROM tenant_ticket_counters WHERE tenant_id = ${tenantId}`);
  // idempotency_keys is service-only and the response_json embeds the
  // tenant id; LIKE is the cheapest way to scope cleanup without an
  // index dance.
  await dbOwner.execute(
    sql`DELETE FROM idempotency_keys WHERE response_json::text LIKE ${"%" + tenantId + "%"}`,
  );
  await dbOwner.execute(sql`DELETE FROM users WHERE tenant_id = ${tenantId}`);
  await dbOwner.execute(sql`DELETE FROM tenants WHERE id = ${tenantId}`);
}

export async function closeOwnerPool(): Promise<void> {
  await ownerClient.end({ timeout: 5 });
}

// `db` is re-exported so tests that just want the runtime pool (for the
// occasional read-only assertion under `withRequestContext`) can grab it
// without re-importing from src.
export { db };
