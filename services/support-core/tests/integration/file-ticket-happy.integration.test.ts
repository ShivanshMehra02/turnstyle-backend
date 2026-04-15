// FileTicket replay: same idempotency_key returns the same ticket and
// creates exactly one row.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { db, withSystemContext } from "../../src/db";
import { fileTicket } from "../../src/grpc/service/support-service";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";
import { userCtx } from "../helpers/ctx";

const tenantId = newTenantId();
let userId: string;

beforeAll(async () => {
  await seedTenant(tenantId);
  userId = await seedUser(tenantId);
});
afterAll(() => deleteTenantData(tenantId));

describe("FileTicket idempotency", () => {
  test("replay returns wasAlreadyFiled=true and inserts only once", async () => {
    const idempotencyKey = "file:idem:1";
    const ctx = userCtx({ tenantId, userId, idempotencyKey });
    const reqCtx = {
      tenantId,
      actorId: `user:${userId}`,
      correlationId: ctx.correlationId,
      idempotencyKey,
    };
    const reqBody = {
      ctx: reqCtx,
      category: "MANUAL_REVIEW" as const,
      priority: "NORMAL" as const,
      subject: "idem test",
      description: "",
      subjectRef: "",
    };

    const first = await fileTicket(reqBody, ctx);
    expect(first.wasAlreadyFiled).toBe(false);

    const second = await fileTicket(reqBody, ctx);
    expect(second.wasAlreadyFiled).toBe(true);
    expect(second.ticket.ticketId).toBe(first.ticket.ticketId);

    // Confirm exactly one row exists for this correlation_id (FileTicket
    // dedupes on correlation_id, stored via the idempotency_keys table).
    const rows = await withSystemContext((tx) =>
      tx.execute<{ n: number }>(
        sql`SELECT COUNT(*)::int AS n FROM tickets WHERE tenant_id = ${tenantId} AND title = 'idem test'`,
      ),
    );
    const n = (rows as unknown as Array<{ n: number }>)[0]?.n ?? 0;
    expect(n).toBe(1);
  });

  test("same key + different body throws request-hash mismatch", async () => {
    // Use a fresh correlation_id so we get a new idempotency key.
    const ctx = userCtx({ tenantId, userId });
    const reqCtx = {
      tenantId,
      actorId: `user:${userId}`,
      correlationId: ctx.correlationId,
      idempotencyKey: ctx.idempotencyKey,
    };
    const base = {
      ctx: reqCtx,
      category: "MANUAL_REVIEW" as const,
      priority: "NORMAL" as const,
      subject: "hash test original",
      description: "",
      subjectRef: "",
    };

    const first = await fileTicket(base, ctx);
    expect(first.wasAlreadyFiled).toBe(false);

    // Same ctx (same correlation_id → same idem key) but different body.
    const altered = { ...base, subject: "hash test CHANGED" };
    expect(fileTicket(altered, ctx)).rejects.toThrow(
      /reused with different request body/,
    );
  });
});
