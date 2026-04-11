// Integration test fixtures. These tests REQUIRE a real Postgres reachable
// at $DATABASE_URL with the box-office schema migrated and the seed data
// loaded (`bun db:setup && bun db:migrate-first && bun db:migrate &&
// bun db:setup-post && bun db:seed`).
//
// The default tenant from seed.sql is reused; tests insert a SECOND tenant
// (TENANT_B) so RLS-negative cases can prove cross-tenant isolation.

import { sql } from "drizzle-orm";
import { db, withOwner, withTenant } from "../../src/db";

export const TENANT_A = "11111111-1111-1111-1111-111111111111";
export const TENANT_B = "99999999-9999-9999-9999-999999999999";
export const EVENT_A = "55555555-5555-5555-5555-555555555555";
export const TIER_A_RESERVED = "66666666-6666-6666-6666-666666666666";
export const TIER_A_GA = "66666666-6666-6666-6666-666666666667";
export const BUYER_DEMO = "44444444-4444-4444-4444-444444444444";

// Provisions the secondary tenant + an event so RLS-negative tests have
// something on the other side. Idempotent.
export async function ensureTenantB(): Promise<void> {
  await withOwner(async (tx) => {
    await tx.execute(sql`
      INSERT INTO tenants (id, name, status, version)
      VALUES (${TENANT_B}, 'Tenant B', 'active', 1)
      ON CONFLICT (id) DO NOTHING
    `);
    await tx.execute(sql`
      INSERT INTO events (id, tenant_id, venue_id, slug, name, status, starts_at, ends_at, currency)
      VALUES (
        '88888888-8888-8888-8888-888888888888',
        ${TENANT_B},
        '22222222-2222-2222-2222-222222222222',
        'tenant-b-show',
        'Tenant B Show',
        'on_sale',
        now() + interval '30 days',
        now() + interval '30 days 3 hours',
        'USD'
      )
      ON CONFLICT (id) DO NOTHING
    `);
  });
}

// Wipe orders/saga events/idempotency keys for the test tenants between runs.
export async function resetTestState(): Promise<void> {
  await withOwner(async (tx) => {
    await tx.execute(
      sql`DELETE FROM order_saga_events WHERE tenant_id IN (${TENANT_A}, ${TENANT_B})`,
    );
    await tx.execute(
      sql`DELETE FROM order_items WHERE tenant_id IN (${TENANT_A}, ${TENANT_B})`,
    );
    await tx.execute(
      sql`DELETE FROM orders WHERE tenant_id IN (${TENANT_A}, ${TENANT_B})`,
    );
    await tx.execute(
      sql`DELETE FROM idempotency_keys WHERE tenant_id IN (${TENANT_A}, ${TENANT_B})`,
    );
    await tx.execute(sql`DELETE FROM payment_webhook_inbox`);
  });
}

export { db, withTenant, withOwner };
