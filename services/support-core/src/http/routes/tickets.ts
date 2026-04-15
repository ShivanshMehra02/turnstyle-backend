// Admin-UI REST surface. Calls the same query modules as the gRPC handlers
// — never loops back through gRPC. Both layers share lib/audit/events.ts
// and lib/idempotency.ts so behavior parity is structural, not coincidental.
//
// Routes are keyed on :public_id (e.g. TUR-42), not on the row uuid. The
// public_id is what the support agent has open in their browser tab; making
// the API match avoids forcing the UI to do an extra lookup just to mutate
// a ticket. RLS still scopes by tenant, and (tenant_id, public_id) is
// effectively unique because the counter is per-tenant.
import { Hono } from "hono";
import { z } from "zod";
import { withRequestContext } from "../../db";
import * as Tickets from "../../db/queries/tickets";
import * as Comments from "../../db/queries/comments";
import * as Events from "../../db/queries/events";
import { withIdempotency, computeRequestHash } from "../../lib/idempotency";
import { recordEvent, type ActorRef } from "../../lib/audit/events";
import { slaDueDates, type Category, type Priority } from "../../lib/sla";
import { NotFoundError, ValidationError, VersionMismatchError } from "../../lib/errors";
import { assertTransition } from "../../lib/ticket-state-machine";
import { requireTenant } from "../middleware/request-context";
import { buildSubjectRef, parseSubjectRef } from "../../grpc/utils/mappers";

export const ticketRoutes = new Hono();

export const fileBody = z.object({
  category: z.enum([
    "buyer_inquiry",
    "dispute",
    "refund_failure",
    "payment_stuck",
    "manual_review",
    "data_correction",
    "tenant_provisioning_failure",
    "other",
  ]),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  subject: z.string().min(1),
  description: z.string().optional().default(""),
  subject_ref: z.string().nullable().optional().default(""),
  // Optional in REST: if absent we generate one from correlation_id. The gRPC
  // surface requires it because internal callers always have it.
  idempotency_key: z.string().min(1).optional(),
});

function actorFromCtx(c: import("hono").Context): ActorRef {
  const principal = c.get("principal");
  if (principal.kind === "user")
    return { kind: "user", userId: principal.user.sub };
  return { kind: "service", service: principal.service };
}

ticketRoutes.post("/v1/tickets", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const correlationId = c.get("correlationId");
  const principal = c.get("principal");
  const parsed = fileBody.safeParse(await c.req.json());
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "invalid body");
  }
  const body = parsed.data;
  const idemKey = `file_ticket:${tenantId}:${body.idempotency_key ?? correlationId}`;
  const reqHash = computeRequestHash({
    category: body.category,
    priority: body.priority,
    subject: body.subject,
    description: body.description,
    subject_ref: body.subject_ref,
  });

  const result = await withRequestContext({ tenantId, actorUserId }, async (tx) => {
    return withIdempotency<{ ticket: Tickets.TicketRow }>(
      tx,
      idemKey,
      "file_ticket",
      reqHash,
      async () => {
        const now = new Date();
        const sla = slaDueDates(body.category as Category, body.priority as Priority, now);
        const refs = parseSubjectRef(body.subject_ref);
        const publicId = await Tickets.nextPublicId(tx, tenantId);
        const inserted = await Tickets.insertTicket(tx, {
          tenantId,
          publicId,
          category: body.category,
          severity: body.priority,
          status: "open",
          title: body.subject,
          description: body.description || null,
          filedByKind: principal.kind === "user" ? "user" : "service",
          filedByUserId: actorUserId,
          filedByService: principal.kind === "service" ? principal.service : null,
          relatedOrderId: refs.relatedOrderId,
          relatedPaymentIntentId: refs.relatedPaymentIntentId,
          relatedBuyerId: refs.relatedBuyerId,
          slaAckDueAt: sla.ackDueAt,
          slaResolveDueAt: sla.resolveDueAt,
          version: 1,
        });
        await recordEvent(tx, {
          tenantId,
          ticketId: inserted.id,
          eventType: "created",
          actor: actorFromCtx(c),
          toStatus: "open",
          correlationId,
          detail: { public_id: publicId, subject_ref: buildSubjectRef(inserted) },
        });
        return { ticket: inserted };
      },
    );
  });

  return c.json(
    { ticket: result.response.ticket, was_already_filed: result.wasAlready },
    result.wasAlready ? 200 : 201,
  );
});

async function loadByPublicId(
  tenantId: string,
  actorUserId: string | null,
  publicId: string,
): Promise<Tickets.TicketRow> {
  const ticket = await withRequestContext({ tenantId, actorUserId }, (tx) =>
    Tickets.getTicketByPublicId(tx, tenantId, publicId),
  );
  if (!ticket) throw new NotFoundError("ticket not found");
  return ticket;
}

ticketRoutes.get("/v1/tickets/:public_id", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const ticket = await loadByPublicId(
    tenantId,
    actorUserId,
    c.req.param("public_id"),
  );
  return c.json({ ticket });
});

export const statusBody = z.object({
  new_status: z.enum(["open", "in_progress", "waiting_user", "resolved", "closed"]),
  expected_version: z.number().int().nonnegative(),
});

ticketRoutes.post("/v1/tickets/:public_id/status", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const correlationId = c.get("correlationId");
  const publicId = c.req.param("public_id");
  const parsed = statusBody.safeParse(await c.req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "invalid body");

  const updated = await withRequestContext({ tenantId, actorUserId }, async (tx) => {
    const before = await Tickets.getTicketByPublicId(tx, tenantId, publicId);
    if (!before) throw new NotFoundError("ticket not found");
    // Same as the gRPC handler: topology before version check.
    assertTransition(before.status, parsed.data.new_status);
    const row = await Tickets.updateStatus(
      tx,
      tenantId,
      before.id,
      parsed.data.new_status,
      parsed.data.expected_version,
      new Date(),
    );
    if (!row) throw new VersionMismatchError(parsed.data.expected_version, before.version);
    await recordEvent(tx, {
      tenantId,
      ticketId: before.id,
      eventType: "status_changed",
      actor: actorFromCtx(c),
      fromStatus: before.status,
      toStatus: parsed.data.new_status,
      correlationId,
    });
    return row;
  });
  return c.json({ ticket: updated });
});

export const assignBody = z.object({
  assignee_user_id: z.string().nullable(),
  expected_version: z.number().int().nonnegative(),
});

ticketRoutes.post("/v1/tickets/:public_id/assign", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const correlationId = c.get("correlationId");
  const publicId = c.req.param("public_id");
  const parsed = assignBody.safeParse(await c.req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "invalid body");

  const updated = await withRequestContext({ tenantId, actorUserId }, async (tx) => {
    const before = await Tickets.getTicketByPublicId(tx, tenantId, publicId);
    if (!before) throw new NotFoundError("ticket not found");
    const row = await Tickets.assign(
      tx,
      tenantId,
      before.id,
      parsed.data.assignee_user_id,
      parsed.data.expected_version,
      new Date(),
    );
    if (!row) throw new VersionMismatchError(parsed.data.expected_version, before.version);
    await recordEvent(tx, {
      tenantId,
      ticketId: before.id,
      eventType: "assigned",
      actor: actorFromCtx(c),
      correlationId,
      detail: { from: before.assignedUserId, to: row.assignedUserId },
    });
    return row;
  });
  return c.json({ ticket: updated });
});

export const commentBody = z.object({
  body: z.string().min(1),
  internal_only: z.boolean().optional().default(false),
});

ticketRoutes.post("/v1/tickets/:public_id/comments", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const correlationId = c.get("correlationId");
  const publicId = c.req.param("public_id");
  const parsed = commentBody.safeParse(await c.req.json());
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "invalid body");
  const principal = c.get("principal");

  const result = await withRequestContext({ tenantId, actorUserId }, async (tx) => {
    const ticket = await Tickets.getTicketByPublicId(tx, tenantId, publicId);
    if (!ticket) throw new NotFoundError("ticket not found");
    const inserted = await Comments.addComment(tx, {
      tenantId,
      ticketId: ticket.id,
      authorKind: principal.kind === "user" ? "user" : "service",
      authorUserId: actorUserId,
      authorService: principal.kind === "service" ? principal.service : null,
      body: parsed.data.body,
      isInternal: parsed.data.internal_only ? "true" : "false",
    });
    await recordEvent(tx, {
      tenantId,
      ticketId: ticket.id,
      eventType: "commented",
      actor: actorFromCtx(c),
      correlationId,
      detail: { comment_id: inserted.id, internal: parsed.data.internal_only },
    });
    return { comment_id: inserted.id, ticket };
  });
  return c.json(result, 201);
});

ticketRoutes.get("/v1/tickets", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const url = new URL(c.req.url);

  // Accept both the frontend's array-style params (status_in[], category_in[])
  // and the original backend params (status, category) as aliases.
  const statusIn =
    url.searchParams.getAll("status_in").length > 0
      ? url.searchParams.getAll("status_in")
      : url.searchParams.getAll("status");
  const categoryIn =
    url.searchParams.getAll("category_in").length > 0
      ? url.searchParams.getAll("category_in")
      : url.searchParams.getAll("category");

  const filters = {
    statusIn,
    categoryIn,
    assigneeUserId: url.searchParams.get("assignee_user_id"),
  };

  // Accept both frontend's limit/cursor and original page_size/page_token.
  const limit = Number(
    url.searchParams.get("limit") ?? url.searchParams.get("page_size") ?? "50",
  );
  const cursor =
    url.searchParams.get("cursor") ?? url.searchParams.get("page_token");

  const result = await withRequestContext({ tenantId, actorUserId }, (tx) =>
    Tickets.listTickets(tx, tenantId, filters, { limit, cursor }),
  );
  return c.json({
    data: result.rows,
    pagination: { next_cursor: result.nextCursor ?? null },
  });
});

ticketRoutes.get("/v1/tickets/:public_id/events", async (c) => {
  const tenantId = requireTenant(c);
  const actorUserId = c.get("actorUserId");
  const publicId = c.req.param("public_id");
  const events = await withRequestContext({ tenantId, actorUserId }, async (tx) => {
    const ticket = await Tickets.getTicketByPublicId(tx, tenantId, publicId);
    if (!ticket) throw new NotFoundError("ticket not found");
    return Events.listEvents(tx, tenantId, ticket.id);
  });
  return c.json({ data: events });
});
