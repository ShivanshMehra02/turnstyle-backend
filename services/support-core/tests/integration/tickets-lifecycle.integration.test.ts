// End-to-end through the SupportService handlers, no gRPC wire involved.
// Exercises FileTicket → AddComment → UpdateStatus → ListTicketEvents.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  addComment,
  fileTicket,
  listTicketEvents,
  updateTicketStatus,
} from "../../src/grpc/service/support-service";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";
import { userCtx } from "../helpers/ctx";

const tenantId = newTenantId();
let userId: string;

beforeAll(async () => {
  await seedTenant(tenantId);
  userId = await seedUser(tenantId);
});
afterAll(() => deleteTenantData(tenantId));

describe("ticket lifecycle", () => {
  test("file → comment → resolve → events", async () => {
    const ctx = userCtx({ tenantId, userId, idempotencyKey: "file:lifecycle:1" });

    const filed = await fileTicket(
      {
        ctx: {
          tenantId,
          actorId: `user:${userId}`,
          correlationId: ctx.correlationId,
          idempotencyKey: ctx.idempotencyKey,
        },
        category: "MANUAL_REVIEW",
        priority: "NORMAL",
        subject: "test ticket",
        description: "from integration test",
        subjectRef: "",
      },
      ctx,
    );
    expect(filed.wasAlreadyFiled).toBe(false);
    expect(filed.ticket.status).toBe("OPEN");
    const tid = filed.ticket.ticketId;
    expect(filed.ticket.version).toBe(1);

    const commented = await addComment(
      {
        ctx: { tenantId, actorId: `user:${userId}`, correlationId: ctx.correlationId, idempotencyKey: "cmt:1" },
        ticketId: tid,
        body: "looking into it",
        internalOnly: false,
      },
      { ...ctx, idempotencyKey: "cmt:1" },
    );
    expect(commented.commentId).toBeTruthy();

    const resolved = await updateTicketStatus(
      {
        ctx: { tenantId, actorId: `user:${userId}`, correlationId: ctx.correlationId, idempotencyKey: "upd:1" },
        ticketId: tid,
        newStatus: "RESOLVED",
        expectedVersion: 1,
      },
      { ...ctx, idempotencyKey: "upd:1" },
    );
    expect(resolved.ticket.status).toBe("RESOLVED");
    expect(resolved.ticket.version).toBe(2);

    const events = await listTicketEvents(
      {
        ctx: { tenantId, actorId: `user:${userId}`, correlationId: ctx.correlationId, idempotencyKey: "" },
        ticketId: tid,
      },
      { ...ctx, idempotencyKey: "" },
    );
    const kinds = events.events.map((e) => e.kind);
    expect(kinds).toContain("created");
    expect(kinds).toContain("commented");
    expect(kinds).toContain("status_changed");
  });
});
