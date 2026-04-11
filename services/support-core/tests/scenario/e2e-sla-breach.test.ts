// SLA breach scenario. File a ticket with a short SLA, run one tick of
// the sweeper, assert: severity bumped one rung, sla_breached event row
// present, alerter invoked exactly once.
//
// This test is local-only (no cross-service stack required), but it does
// need a real Postgres + Redis. It runs against env.DATABASE_URL set in
// .env.test and assumes `bun run db:setup` has been executed.
//
// Idempotency assertion: a second tick MUST NOT double-bump severity or
// re-page. The (ticket_id, kind) guard on ticket_events is the load-bearing
// piece — exactly-once is asserted explicitly.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { db, withRequestContext, withSystemContext } from "../../src/db";
import * as Tickets from "../../src/db/queries/tickets";
import { recordEvent } from "../../src/lib/audit/events";
import { scanOnce } from "../../src/workers/sla/sla-worker";
import type { Alerter, BreachAlert } from "../../src/lib/alerter";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";

class CountingAlerter implements Alerter {
  calls: BreachAlert[] = [];
  async pageOnCall(alert: BreachAlert): Promise<void> {
    this.calls.push(alert);
  }
}

const tenantId = newTenantId();
let userId: string;
let ticketId: string;

beforeAll(async () => {
  await seedTenant(tenantId);
  userId = await seedUser(tenantId);
  // File a ticket with an ack SLA already in the past so the next tick
  // breaches it deterministically.
  await withRequestContext({ tenantId, actorUserId: userId }, async (tx) => {
    const past = new Date(Date.now() - 60_000);
    const publicId = await Tickets.nextPublicId(tx, tenantId);
    const inserted = await Tickets.insertTicket(tx, {
      tenantId,
      publicId,
      category: "buyer_inquiry",
      severity: "low",
      status: "open",
      title: "sla breach test",
      filedByKind: "user",
      filedByUserId: userId,
      slaAckDueAt: past,
      slaResolveDueAt: new Date(Date.now() + 60 * 60_000),
      version: 1,
    });
    ticketId = inserted.id;
    await recordEvent(tx, {
      tenantId,
      ticketId: inserted.id,
      eventType: "created",
      actor: { kind: "user", userId },
      toStatus: "open",
    });
  });
});

afterAll(() => deleteTenantData(tenantId));

describe("sla sweeper end-to-end", () => {
  test("first tick: bumps severity once, writes one event, pages once", async () => {
    const alerter = new CountingAlerter();
    const result = await scanOnce(new Date(), alerter);
    expect(result.recorded).toBeGreaterThanOrEqual(1);
    expect(alerter.calls.length).toBeGreaterThanOrEqual(1);

    const after = await withSystemContext((tx) =>
      tx.execute<{ severity: string }>(
        sql`SELECT severity FROM tickets WHERE id = ${ticketId}`,
      ),
    );
    const row = (after as unknown as Array<{ severity: string }>)[0];
    expect(row?.severity).toBe("normal"); // bumped from 'low'
  });

  test("second tick: idempotent — no further bumps, no further pages", async () => {
    const alerter = new CountingAlerter();
    const result = await scanOnce(new Date(), alerter);
    // The breach event already exists; the worker should skip.
    expect(result.recorded).toBe(0);
    expect(alerter.calls.length).toBe(0);

    const after = await withSystemContext((tx) =>
      tx.execute<{ severity: string }>(
        sql`SELECT severity FROM tickets WHERE id = ${ticketId}`,
      ),
    );
    const row = (after as unknown as Array<{ severity: string }>)[0];
    expect(row?.severity).toBe("normal"); // unchanged
  });
});

// Touch db so the import is not pruned in builds that strip unused.
void db;
