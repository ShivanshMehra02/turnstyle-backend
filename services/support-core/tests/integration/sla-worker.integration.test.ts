// SLA breach scanner: a ticket with sla_ack_due_at in the past gets
// exactly one sla_breached event on the first scan, and zero additional
// events on subsequent scans (idempotent).
//
// Fixture is seeded via dbOwner (RLS-bypass) because the system_scan
// policies are SELECT-only — writes have to come from somewhere that
// either binds app.tenant_id or sits outside RLS, and dbOwner is the
// right pool for fixture lifecycle (see tests/helpers/db.ts header).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { withSystemContext } from "../../src/db";
import { scanOnce } from "../../src/workers/sla/sla-worker";
import {
  dbOwner,
  deleteTenantData,
  newTenantId,
  seedTenant,
  seedUser,
} from "../helpers/db";

const tenantId = newTenantId();
let ticketId: string;

beforeAll(async () => {
  await seedTenant(tenantId);
  const userId = await seedUser(tenantId);
  ticketId = "00000000-0000-0000-0000-0000000000aa";
  // postgres-js doesn't auto-coerce Date in raw sql template literals;
  // pass an ISO string and let the column accept it.
  const overdueAt = new Date(Date.now() - 60_000).toISOString();
  await dbOwner.execute(sql`
    INSERT INTO tickets (
      id, tenant_id, public_id, category, severity, status, title,
      filed_by_kind, filed_by_user_id,
      sla_ack_due_at, version
    ) VALUES (
      ${ticketId}, ${tenantId}, 'TUR-99', 'manual_review', 'normal', 'open',
      'sla test', 'user', ${userId},
      ${overdueAt}, 1
    )
  `);
});
afterAll(() => deleteTenantData(tenantId));

describe("scanOnce", () => {
  test("records breach exactly once across two ticks", async () => {
    const first = await scanOnce(new Date());
    expect(first.recorded).toBeGreaterThanOrEqual(1);

    const second = await scanOnce(new Date());
    // Same candidates, but every breach has already been recorded.
    expect(second.recorded).toBe(0);

    const events = await withSystemContext((tx) =>
      tx.execute<{ n: number }>(
        sql`SELECT COUNT(*)::int AS n FROM ticket_events WHERE ticket_id = ${ticketId} AND event_type = 'sla_breached'`,
      ),
    );
    const n = (events as unknown as Array<{ n: number }>)[0]?.n ?? 0;
    expect(n).toBe(1);
  });
});
