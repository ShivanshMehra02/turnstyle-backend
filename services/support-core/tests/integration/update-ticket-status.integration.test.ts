// UpdateTicketStatus: happy-path lifecycle through the state machine, plus
// the illegal-transition rejection path.
//
// The state machine lives in `src/lib/ticket-state-machine.ts`. The handler
// must check the topology BEFORE the version-conflict check so a UI bug
// pushing `closed → open` returns INVALID_ARGUMENT (well-defined error)
// instead of FAILED_PRECONDITION (the version-mismatch coincidence).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  fileTicket,
  updateTicketStatus,
} from "../../src/grpc/service/support-service";
import { IllegalTransitionError } from "../../src/lib/errors";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";
import { userCtx } from "../helpers/ctx";

const tenantId = newTenantId();
let userId: string;

beforeAll(async () => {
  await seedTenant(tenantId);
  userId = await seedUser(tenantId);
});
afterAll(() => deleteTenantData(tenantId));

async function fileFresh(subject: string) {
  const ctx = userCtx({
    tenantId,
    userId,
    idempotencyKey: `file:${subject}:${Math.random()}`,
  });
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
      subject,
      description: "",
      subjectRef: "",
    },
    ctx,
  );
  return { ctx, ticket: filed.ticket };
}

describe("UpdateTicketStatus", () => {
  test("open → in_progress → resolved → closed (legal lifecycle)", async () => {
    const { ctx, ticket } = await fileFresh("legal-lifecycle");

    const inProgress = await updateTicketStatus(
      {
        ctx: {
          tenantId,
          actorId: `user:${userId}`,
          correlationId: ctx.correlationId,
          idempotencyKey: "upd:1",
        },
        ticketId: ticket.ticketId,
        newStatus: "IN_PROGRESS",
        expectedVersion: 1,
      },
      { ...ctx, idempotencyKey: "upd:1" },
    );
    expect(inProgress.ticket.status).toBe("IN_PROGRESS");
    expect(inProgress.ticket.version).toBe(2);

    const resolved = await updateTicketStatus(
      {
        ctx: {
          tenantId,
          actorId: `user:${userId}`,
          correlationId: ctx.correlationId,
          idempotencyKey: "upd:2",
        },
        ticketId: ticket.ticketId,
        newStatus: "RESOLVED",
        expectedVersion: 2,
      },
      { ...ctx, idempotencyKey: "upd:2" },
    );
    expect(resolved.ticket.status).toBe("RESOLVED");
    expect(resolved.ticket.version).toBe(3);

    const closed = await updateTicketStatus(
      {
        ctx: {
          tenantId,
          actorId: `user:${userId}`,
          correlationId: ctx.correlationId,
          idempotencyKey: "upd:3",
        },
        ticketId: ticket.ticketId,
        newStatus: "CLOSED",
        expectedVersion: 3,
      },
      { ...ctx, idempotencyKey: "upd:3" },
    );
    expect(closed.ticket.status).toBe("CLOSED");
    expect(closed.ticket.version).toBe(4);
  });

  test("closed → open is rejected with IllegalTransitionError", async () => {
    const { ctx, ticket } = await fileFresh("illegal-reopen");

    // Walk the ticket to closed via legal hops first.
    await updateTicketStatus(
      {
        ctx: {
          tenantId,
          actorId: `user:${userId}`,
          correlationId: ctx.correlationId,
          idempotencyKey: "ill:1",
        },
        ticketId: ticket.ticketId,
        newStatus: "CLOSED",
        expectedVersion: 1,
      },
      { ...ctx, idempotencyKey: "ill:1" },
    );

    // Now try to push it back to OPEN — illegal.
    let caught: unknown;
    try {
      await updateTicketStatus(
        {
          ctx: {
            tenantId,
            actorId: `user:${userId}`,
            correlationId: ctx.correlationId,
            idempotencyKey: "ill:2",
          },
          ticketId: ticket.ticketId,
          newStatus: "OPEN",
          expectedVersion: 2,
        },
        { ...ctx, idempotencyKey: "ill:2" },
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(IllegalTransitionError);
  });

  test("illegal transition is rejected BEFORE the version check", async () => {
    // This is the "topology check before version check" guarantee. We
    // pass a deliberately-wrong expectedVersion AND an illegal target —
    // the handler must surface the illegal-transition error, not the
    // version mismatch.
    const { ctx, ticket } = await fileFresh("topology-before-version");

    await updateTicketStatus(
      {
        ctx: {
          tenantId,
          actorId: `user:${userId}`,
          correlationId: ctx.correlationId,
          idempotencyKey: "tbv:1",
        },
        ticketId: ticket.ticketId,
        newStatus: "CLOSED",
        expectedVersion: 1,
      },
      { ...ctx, idempotencyKey: "tbv:1" },
    );

    let caught: unknown;
    try {
      await updateTicketStatus(
        {
          ctx: {
            tenantId,
            actorId: `user:${userId}`,
            correlationId: ctx.correlationId,
            idempotencyKey: "tbv:2",
          },
          ticketId: ticket.ticketId,
          newStatus: "OPEN", // illegal from closed
          expectedVersion: 99, // ALSO wrong
        },
        { ...ctx, idempotencyKey: "tbv:2" },
      );
    } catch (err) {
      caught = err;
    }
    // The illegal-transition error wins because the topology check runs
    // first. If we got a VersionMismatchError here, the handler ordering
    // has regressed.
    expect(caught).toBeInstanceOf(IllegalTransitionError);
  });
});
