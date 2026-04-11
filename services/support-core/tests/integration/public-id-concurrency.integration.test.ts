// Concurrent FileTicket against the same tenant. The atomic counter UPSERT
// in nextPublicId is what makes this safe — a naive MAX(public_id)+1 would
// silently produce gaps or duplicates here. Run with N=20 to give the race
// a chance to fire.
//
// This test is the regression guard for the round-1 candidate trap called
// out in src/db/queries/tickets.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { withRequestContext, withSystemContext } from "../../src/db";
import * as Tickets from "../../src/db/queries/tickets";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";

const tenantId = newTenantId();
let userId: string;

beforeAll(async () => {
  await seedTenant(tenantId);
  userId = await seedUser(tenantId);
});
afterAll(() => deleteTenantData(tenantId));

describe("nextPublicId under concurrency", () => {
  test("20 concurrent inserts produce 20 distinct, monotonic, no-gap public_ids", async () => {
    const N = 20;
    const inserts = Array.from({ length: N }, (_, i) =>
      withRequestContext({ tenantId, actorUserId: userId }, async (tx) => {
        const publicId = await Tickets.nextPublicId(tx, tenantId);
        await Tickets.insertTicket(tx, {
          tenantId,
          publicId,
          category: "buyer_inquiry",
          severity: "normal",
          status: "open",
          title: `concurrent-${i}`,
          filedByKind: "user",
          filedByUserId: userId,
          version: 1,
        });
        return publicId;
      }),
    );
    const ids = await Promise.all(inserts);

    // Distinct
    expect(new Set(ids).size).toBe(N);

    // Format
    for (const id of ids) {
      expect(id).toMatch(/^TUR-\d+$/);
    }

    // Monotonic + no gaps over the assigned range
    const nums = ids.map((s) => Number(s.replace("TUR-", ""))).sort((a, b) => a - b);
    const min = nums[0]!;
    for (let i = 0; i < nums.length; i++) {
      expect(nums[i]).toBe(min + i);
    }

    // DB matches in-memory set
    const rows = (await withSystemContext((tx) =>
      tx.execute<{ public_id: string }>(
        sql`SELECT public_id FROM tickets WHERE tenant_id = ${tenantId}`,
      ),
    )) as unknown as Array<{ public_id: string }>;
    expect(rows.length).toBe(N);
  });
});
