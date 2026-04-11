// Single funnel into ticket_events. Every state change in support-core
// MUST go through here so the audit log stays complete and consistent.
// Direct inserts into ticket_events from query helpers are forbidden.
import { appendEvent, type EventRow } from "../../db/queries/events";
import type { Tx } from "../../db";

export type EventType =
  | "created"
  | "status_changed"
  | "assigned"
  | "commented"
  | "sla_breached";

export interface ActorRef {
  /** 'user' | 'service' | 'system' */
  kind: string;
  /** Stable user uuid when kind === 'user'. */
  userId?: string | null;
  /** Service name when kind === 'service'. */
  service?: string | null;
}

export interface RecordEventInput {
  tenantId: string;
  ticketId: string;
  eventType: EventType;
  actor: ActorRef;
  fromStatus?: string | null;
  toStatus?: string | null;
  correlationId?: string | null;
  detail?: Record<string, unknown>;
}

export async function recordEvent(
  tx: Tx,
  input: RecordEventInput,
): Promise<EventRow> {
  return appendEvent(tx, {
    tenantId: input.tenantId,
    ticketId: input.ticketId,
    eventType: input.eventType,
    actorKind: input.actor.kind,
    actorUserId: input.actor.userId ?? null,
    actorService: input.actor.service ?? null,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus ?? null,
    correlationId: input.correlationId ?? null,
    detail: input.detail ?? {},
  });
}
