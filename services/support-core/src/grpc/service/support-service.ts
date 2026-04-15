// SupportService handler implementations. Each function takes the proto
// request + the resolved context (from wrap()) and returns the proto
// response. wrap() handles try/catch + error mapping.
//
// Architectural rules followed here:
//   * Every mutation runs inside withRequestContext(...) — RLS context.
//   * Every state change writes a ticket_events row via lib/audit/events.ts.
//   * Optimistic concurrency on update/assign via expected_version.
//   * FileTicket is idempotent on ctx.idempotency_key — replays return
//     was_already_filed=true with the existing ticket.
import { withRequestContext } from "../../db";
import { withIdempotency, computeRequestHash } from "../../lib/idempotency";
import * as Tickets from "../../db/queries/tickets";
import * as Comments from "../../db/queries/comments";
import * as Events from "../../db/queries/events";
import { recordEvent, type ActorRef } from "../../lib/audit/events";
import { slaDueDates, type Category, type Priority } from "../../lib/sla";
import { NotFoundError, VersionMismatchError } from "../../lib/errors";
import { assertTransition } from "../../lib/ticket-state-machine";
import type { ResolvedContext } from "../interceptors/request-context";
import {
  buildSubjectRef,
  categoryFromProto,
  eventRowToProto,
  parseSubjectRef,
  priorityFromProto,
  statusFromProto,
  ticketRowToProto,
} from "../utils/mappers";
import type {
  AddCommentRequest,
  AddCommentResponse,
  AssignTicketRequest,
  AssignTicketResponse,
  FileTicketRequest,
  FileTicketResponse,
  GetTicketRequest,
  GetTicketResponse,
  ListTicketEventsRequest,
  ListTicketEventsResponse,
  ListTicketsRequest,
  ListTicketsResponse,
  UpdateTicketStatusRequest,
  UpdateTicketStatusResponse,
} from "../types";

function actorFromContext(ctx: ResolvedContext): ActorRef {
  if (ctx.principal.kind === "user") {
    return { kind: "user", userId: ctx.principal.user.sub };
  }
  return { kind: "service", service: ctx.principal.service };
}

export async function fileTicket(
  req: FileTicketRequest,
  ctx: ResolvedContext,
): Promise<FileTicketResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      // Per spec: FileTicket is idempotent on correlation_id. The upstream
      // caller (identity-core / box-office) knows correlation_id at the
      // moment it decides to file, but doesn't have a stable entity_id yet
      // — that's exactly the case the dedicated idempotency_keys table was
      // built for.
      const idempotencyKey = `file_ticket:${ctx.tenantId}:${ctx.correlationId}`;
      const reqHash = computeRequestHash({
        subject: req.subject,
        description: req.description,
        category: req.category,
        priority: req.priority,
        subjectRef: req.subjectRef,
      });
      const result = await withIdempotency<{
        ticket: ReturnType<typeof ticketRowToProto>;
      }>(tx, idempotencyKey, "file_ticket", reqHash, async () => {
        const now = new Date();
        const category = categoryFromProto(req.category) as Category;
        const priority = priorityFromProto(req.priority) as Priority;
        const sla = slaDueDates(category, priority, now);
        const refs = parseSubjectRef(req.subjectRef ?? "");
        const publicId = await Tickets.nextPublicId(tx, ctx.tenantId);

        const inserted = await Tickets.insertTicket(tx, {
          tenantId: ctx.tenantId,
          publicId,
          category,
          severity: priority,
          status: "open",
          title: req.subject,
          description: req.description || null,
          filedByKind: ctx.principal.kind === "user" ? "user" : "service",
          filedByUserId: ctx.actorUserId,
          filedByService:
            ctx.principal.kind === "service" ? ctx.principal.service : null,
          relatedOrderId: refs.relatedOrderId,
          relatedPaymentIntentId: refs.relatedPaymentIntentId,
          relatedBuyerId: refs.relatedBuyerId,
          slaAckDueAt: sla.ackDueAt,
          slaResolveDueAt: sla.resolveDueAt,
          version: 1,
        });

        await recordEvent(tx, {
          tenantId: ctx.tenantId,
          ticketId: inserted.id,
          eventType: "created",
          actor: actorFromContext(ctx),
          toStatus: "open",
          correlationId: ctx.correlationId,
          detail: { public_id: publicId, subject_ref: buildSubjectRef(inserted) },
        });

        return { ticket: ticketRowToProto(inserted) };
      });

      return { ticket: result.response.ticket, wasAlreadyFiled: result.wasAlready };
    },
  );
}

export async function getTicket(
  req: GetTicketRequest,
  ctx: ResolvedContext,
): Promise<GetTicketResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      const row = await Tickets.getTicketById(tx, ctx.tenantId, req.ticketId);
      if (!row) throw new NotFoundError("ticket not found");
      return { ticket: ticketRowToProto(row) };
    },
  );
}

export async function updateTicketStatus(
  req: UpdateTicketStatusRequest,
  ctx: ResolvedContext,
): Promise<UpdateTicketStatusResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      const newStatus = statusFromProto(req.newStatus);
      const before = await Tickets.getTicketById(tx, ctx.tenantId, req.ticketId);
      if (!before) throw new NotFoundError("ticket not found");

      // Topology check before the version-conflict check, so a UI bug
      // that tries closed→open gets a clear INVALID_ARGUMENT instead of
      // the version mismatch it would otherwise see after losing the
      // race against itself.
      assertTransition(before.status, newStatus);

      const updated = await Tickets.updateStatus(
        tx,
        ctx.tenantId,
        req.ticketId,
        newStatus,
        req.expectedVersion,
        new Date(),
      );
      if (!updated) {
        throw new VersionMismatchError(req.expectedVersion, before.version);
      }

      await recordEvent(tx, {
        tenantId: ctx.tenantId,
        ticketId: updated.id,
        eventType: "status_changed",
        actor: actorFromContext(ctx),
        fromStatus: before.status,
        toStatus: newStatus,
        correlationId: ctx.correlationId,
      });

      return { ticket: ticketRowToProto(updated) };
    },
  );
}

export async function assignTicket(
  req: AssignTicketRequest,
  ctx: ResolvedContext,
): Promise<AssignTicketResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      const before = await Tickets.getTicketById(tx, ctx.tenantId, req.ticketId);
      if (!before) throw new NotFoundError("ticket not found");

      const updated = await Tickets.assign(
        tx,
        ctx.tenantId,
        req.ticketId,
        req.assigneeUserId || null,
        req.expectedVersion,
        new Date(),
      );
      if (!updated) {
        throw new VersionMismatchError(req.expectedVersion, before.version);
      }

      await recordEvent(tx, {
        tenantId: ctx.tenantId,
        ticketId: updated.id,
        eventType: "assigned",
        actor: actorFromContext(ctx),
        correlationId: ctx.correlationId,
        detail: {
          from: before.assignedUserId,
          to: updated.assignedUserId,
        },
      });

      return { ticket: ticketRowToProto(updated) };
    },
  );
}

export async function addComment(
  req: AddCommentRequest,
  ctx: ResolvedContext,
): Promise<AddCommentResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      const ticket = await Tickets.getTicketById(tx, ctx.tenantId, req.ticketId);
      if (!ticket) throw new NotFoundError("ticket not found");

      const inserted = await Comments.addComment(tx, {
        tenantId: ctx.tenantId,
        ticketId: req.ticketId,
        authorKind: ctx.principal.kind === "user" ? "user" : "service",
        authorUserId: ctx.actorUserId,
        authorService:
          ctx.principal.kind === "service" ? ctx.principal.service : null,
        body: req.body,
        isInternal: req.internalOnly ? "true" : "false",
      });

      await recordEvent(tx, {
        tenantId: ctx.tenantId,
        ticketId: req.ticketId,
        eventType: "commented",
        actor: actorFromContext(ctx),
        correlationId: ctx.correlationId,
        detail: { comment_id: inserted.id, internal: req.internalOnly },
      });

      return { commentId: inserted.id, ticket: ticketRowToProto(ticket) };
    },
  );
}

export async function listTickets(
  req: ListTicketsRequest,
  ctx: ResolvedContext,
): Promise<ListTicketsResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      const result = await Tickets.listTickets(
        tx,
        ctx.tenantId,
        {
          statusIn: req.statusIn?.map(statusFromProto),
          categoryIn: req.categoryIn?.map(categoryFromProto),
          assigneeUserId: req.assigneeUserId || null,
        },
        {
          limit: clampPageSize(req.page?.pageSize),
          cursor: req.page?.pageToken || null,
        },
      );
      return {
        tickets: result.rows.map(ticketRowToProto),
        page: { nextPageToken: result.nextCursor ?? "" },
      };
    },
  );
}

export async function listTicketEvents(
  req: ListTicketEventsRequest,
  ctx: ResolvedContext,
): Promise<ListTicketEventsResponse> {
  return withRequestContext(
    { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
    async (tx) => {
      const limit = clampPageSize(req.page?.pageSize);
      const rows = await Events.listEvents(tx, ctx.tenantId, req.ticketId, limit);
      return {
        events: rows.map(eventRowToProto),
        page: { nextPageToken: "" }, // single-page for now
      };
    },
  );
}

function clampPageSize(n: number | undefined): number {
  if (!n || n <= 0) return 50;
  if (n > 200) return 200;
  return n;
}
