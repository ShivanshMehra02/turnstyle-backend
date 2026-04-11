// Read helpers for the catalog. Listings are scoped by RLS so the same
// query reads "this tenant's events" when called inside `withTenant`.

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "../index";
import { events, eventTiers, orderItems, orders } from "../schema";

export async function listEvents(tx: Tx) {
  return tx.select().from(events);
}

export async function getEventById(tx: Tx, id: string) {
  const rows = await tx.select().from(events).where(eq(events.id, id)).limit(1);
  return rows[0];
}

export async function getTiersForEvent(tx: Tx, eventId: string) {
  return tx.select().from(eventTiers).where(eq(eventTiers.eventId, eventId));
}

export async function getTierById(tx: Tx, tierId: string) {
  const rows = await tx
    .select()
    .from(eventTiers)
    .where(eq(eventTiers.id, tierId))
    .limit(1);
  return rows[0];
}

export async function getTierByIdForEvent(tx: Tx, eventId: string, tierId: string) {
  const rows = await tx
    .select()
    .from(eventTiers)
    .where(and(eq(eventTiers.eventId, eventId), eq(eventTiers.id, tierId)))
    .limit(1);
  return rows[0];
}

export async function getTierForEventByKind(
  tx: Tx,
  eventId: string,
  kind: "reserved" | "ga",
) {
  const rows = await tx
    .select()
    .from(eventTiers)
    .where(and(eq(eventTiers.eventId, eventId), eq(eventTiers.kind, kind)))
    .orderBy(asc(eventTiers.sortOrder))
    .limit(1);
  return rows[0];
}

export async function getConsumedGaQuantityForTier(tx: Tx, tierId: string) {
  const rows = await tx
    .select({
      consumed: sql<number>`coalesce(sum(coalesce(${orderItems.gaQuantity}, ${orderItems.quantity})), 0)`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orderItems.tierId, tierId),
        inArray(orders.status, [
          "awaiting_payment",
          "payment_succeeded",
          "issued",
          "pending_resolution",
          "refund_requested",
        ]),
      ),
    );
  return Number(rows[0]?.consumed ?? 0);
}

// First reserved tier for an event in display order. Used by the
// flat-form POST /v1/orders to map a list of seat ids back to a single
// tier without forcing the buyer client to know the tier id.
export async function getReservedTierForEvent(tx: Tx, eventId: string) {
  const rows = await tx
    .select()
    .from(eventTiers)
    .where(and(eq(eventTiers.eventId, eventId), eq(eventTiers.kind, "reserved")))
    .orderBy(asc(eventTiers.sortOrder))
    .limit(1);
  return rows[0];
}
