// Translate between DB rows and proto messages. Field names diverge:
// the proto Ticket uses {subject, subjectRef, assigneeUserId, priority},
// while the DB row uses {title, related_*, assigned_user_id, severity}.
// Centralizing the translation here keeps handlers and HTTP routes from
// drifting.
import type { TicketRow } from "../../db/queries/tickets";
import type { EventRow } from "../../db/queries/events";
import type {
  Ticket,
  TicketCategory,
  TicketEvent,
  TicketPriority,
  TicketStatus,
} from "../types";

const CATEGORY_DB_TO_PROTO: Record<string, TicketCategory> = {
  buyer_inquiry: "BUYER_INQUIRY",
  dispute: "DISPUTE",
  refund_failure: "REFUND_FAILURE",
  payment_stuck: "PAYMENT_STUCK",
  manual_review: "MANUAL_REVIEW",
  data_correction: "DATA_CORRECTION",
  tenant_provisioning_failure: "TENANT_PROVISIONING_FAILURE",
};
const CATEGORY_PROTO_TO_DB: Record<TicketCategory, string> = {
  TICKET_CATEGORY_UNSPECIFIED: "other",
  BUYER_INQUIRY: "buyer_inquiry",
  DISPUTE: "dispute",
  REFUND_FAILURE: "refund_failure",
  PAYMENT_STUCK: "payment_stuck",
  MANUAL_REVIEW: "manual_review",
  DATA_CORRECTION: "data_correction",
  TENANT_PROVISIONING_FAILURE: "tenant_provisioning_failure",
};

const STATUS_DB_TO_PROTO: Record<string, TicketStatus> = {
  open: "OPEN",
  in_progress: "IN_PROGRESS",
  waiting_user: "WAITING_ON_USER",
  resolved: "RESOLVED",
  closed: "CLOSED",
};
const STATUS_PROTO_TO_DB: Record<TicketStatus, string> = {
  TICKET_STATUS_UNSPECIFIED: "open",
  OPEN: "open",
  IN_PROGRESS: "in_progress",
  WAITING_ON_USER: "waiting_user",
  RESOLVED: "resolved",
  CLOSED: "closed",
};

const PRIORITY_DB_TO_PROTO: Record<string, TicketPriority> = {
  low: "LOW",
  normal: "NORMAL",
  high: "HIGH",
  urgent: "URGENT",
};
const PRIORITY_PROTO_TO_DB: Record<TicketPriority, string> = {
  TICKET_PRIORITY_UNSPECIFIED: "normal",
  LOW: "low",
  NORMAL: "normal",
  HIGH: "high",
  URGENT: "urgent",
};

export function categoryFromProto(c: TicketCategory): string {
  return CATEGORY_PROTO_TO_DB[c] ?? "other";
}
export function categoryToProto(c: string): TicketCategory {
  return CATEGORY_DB_TO_PROTO[c] ?? "TICKET_CATEGORY_UNSPECIFIED";
}
export function statusFromProto(s: TicketStatus): string {
  return STATUS_PROTO_TO_DB[s] ?? "open";
}
export function statusToProto(s: string): TicketStatus {
  return STATUS_DB_TO_PROTO[s] ?? "TICKET_STATUS_UNSPECIFIED";
}
export function priorityFromProto(p: TicketPriority): string {
  return PRIORITY_PROTO_TO_DB[p] ?? "normal";
}
export function priorityToProto(p: string): TicketPriority {
  return PRIORITY_DB_TO_PROTO[p] ?? "TICKET_PRIORITY_UNSPECIFIED";
}

/**
 * Compose subject_ref from whichever related_* column is set. The proto's
 * single-field subject_ref is intentionally lossy: only one ref makes sense
 * per ticket; if multiple are set we prefer order > payment > buyer.
 */
export function buildSubjectRef(row: TicketRow): string {
  if (row.relatedOrderId) return `order:${row.relatedOrderId}`;
  if (row.relatedPaymentIntentId) return `payment:${row.relatedPaymentIntentId}`;
  if (row.relatedBuyerId) return `buyer:${row.relatedBuyerId}`;
  return "";
}

/**
 * Inverse of buildSubjectRef. Used by FileTicket to populate the right
 * related_* column from the incoming proto subject_ref string.
 */
export function parseSubjectRef(subjectRef: string): {
  relatedOrderId: string | null;
  relatedPaymentIntentId: string | null;
  relatedBuyerId: string | null;
} {
  const out = {
    relatedOrderId: null as string | null,
    relatedPaymentIntentId: null as string | null,
    relatedBuyerId: null as string | null,
  };
  if (!subjectRef) return out;
  const [kind, value] = subjectRef.split(":", 2);
  if (!kind || !value) return out;
  if (kind === "order") out.relatedOrderId = value;
  else if (kind === "payment") out.relatedPaymentIntentId = value;
  else if (kind === "buyer") out.relatedBuyerId = value;
  return out;
}

export function ticketRowToProto(row: TicketRow): Ticket {
  return {
    ticketId: row.id,
    tenantId: row.tenantId,
    category: categoryToProto(row.category),
    status: statusToProto(row.status),
    priority: priorityToProto(row.severity),
    subject: row.title,
    description: row.description ?? "",
    subjectRef: buildSubjectRef(row),
    assigneeUserId: row.assignedUserId ?? "",
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    slaDueAt: (row.slaResolveDueAt ?? row.slaAckDueAt ?? row.createdAt).toISOString(),
    version: row.version,
  };
}

export function eventRowToProto(row: EventRow): TicketEvent {
  return {
    eventId: row.id,
    ticketId: row.ticketId,
    at: row.createdAt.toISOString(),
    kind: row.eventType,
    actorId:
      row.actorKind === "user" && row.actorUserId
        ? `user:${row.actorUserId}`
        : row.actorKind === "service" && row.actorService
        ? `service:${row.actorService}`
        : `system:${row.actorKind}`,
    payloadJson: JSON.stringify({
      from_status: row.fromStatus,
      to_status: row.toStatus,
      detail: row.detail,
    }),
  };
}
