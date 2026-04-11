// Ticket events: append-only audit log. The ONLY writer is appendEvent;
// every state-mutation path goes through lib/audit/events.ts which calls
// this. There is no update / delete by design — these rows survive forever.
import { and, asc, eq, sql } from "drizzle-orm";
import { ticketEvents } from "../schema/tickets";
import type { Tx } from "../index";

export type EventRow = typeof ticketEvents.$inferSelect;
export type NewEvent = typeof ticketEvents.$inferInsert;

export async function appendEvent(tx: Tx, values: NewEvent): Promise<EventRow> {
  const [row] = await tx.insert(ticketEvents).values(values).returning();
  if (!row) throw new Error("appendEvent: no row returned");
  return row;
}

export async function listEvents(
  tx: Tx,
  tenantId: string,
  ticketId: string,
  limit = 100,
): Promise<EventRow[]> {
  return tx
    .select()
    .from(ticketEvents)
    .where(
      and(
        eq(ticketEvents.tenantId, tenantId),
        eq(ticketEvents.ticketId, ticketId),
      ),
    )
    .orderBy(asc(ticketEvents.createdAt))
    .limit(limit);
}

/**
 * Idempotency check for the SLA worker: have we already recorded a breach
 * of this kind ('ack'|'resolve') for this ticket?
 */
export async function hasSlaBreachEvent(
  tx: Tx,
  tenantId: string,
  ticketId: string,
  kind: "ack" | "resolve",
): Promise<boolean> {
  const [row] = await tx
    .select({ id: ticketEvents.id })
    .from(ticketEvents)
    .where(
      and(
        eq(ticketEvents.tenantId, tenantId),
        eq(ticketEvents.ticketId, ticketId),
        eq(ticketEvents.eventType, "sla_breached"),
        sql`${ticketEvents.detail}->>'kind' = ${kind}`,
      ),
    )
    .limit(1);
  return !!row;
}
