// Query helpers for the orders aggregate. Every function takes a `tx`
// because they only ever run inside a `withTenant` (or `withOwner`)
// transaction — no helper opens its own connection.

import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "../index";
import { orders, orderItems, orderSagaEvents } from "../schema";

export interface CreateOrderInput {
  tenantId: string;
  eventId: string;
  buyerId: string;
  items: Array<{
    tierId: string;
    quantity: number;
    unitPriceCents: number;
    seatIds?: string[];
    gaQuantity?: number;
  }>;
  currency?: string;
}

export async function createOrder(tx: Tx, input: CreateOrderInput) {
  const subtotal = input.items.reduce(
    (s, i) => s + i.unitPriceCents * i.quantity,
    0,
  );
  const [order] = await tx
    .insert(orders)
    .values({
      tenantId: input.tenantId,
      eventId: input.eventId,
      buyerId: input.buyerId,
      status: "pending",
      subtotalCents: subtotal,
      totalCents: subtotal,
      currency: input.currency ?? "USD",
    })
    .returning();
  if (!order) throw new Error("createOrder: insert returned no row");

  if (input.items.length > 0) {
    await tx.insert(orderItems).values(
      input.items.map((i) => ({
        tenantId: input.tenantId,
        orderId: order.id,
        tierId: i.tierId,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        lineTotalCents: i.unitPriceCents * i.quantity,
        seatIds: i.seatIds ?? null,
        gaQuantity: i.gaQuantity ?? null,
      })),
    );
  }
  return order;
}

export async function getOrderById(tx: Tx, id: string) {
  const rows = await tx.select().from(orders).where(eq(orders.id, id)).limit(1);
  return rows[0];
}

export async function getOrderItems(tx: Tx, orderId: string) {
  return tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
}

// Locks the order row FOR UPDATE, bumps last_saga_attempt, transitions
// status, and appends an order_saga_events row. Returns the new attempt
// number — caller passes this into buildOpKey() for any outbound RPC.
//
// This is the ONLY way order state should change. Direct updates that
// bypass enterState are bugs.
export async function enterState(
  tx: Tx,
  args: {
    orderId: string;
    fromStatus: string;
    toStatus: string;
    actor: string;
    correlationId?: string;
    detail?: Record<string, unknown>;
  },
): Promise<{ attemptN: number; tenantId: string }> {
  // SELECT FOR UPDATE the order row to serialize concurrent saga
  // transitions on the same order.
  const locked = (await tx.execute(
    sql`SELECT id, tenant_id, status, last_saga_attempt
        FROM orders WHERE id = ${args.orderId} FOR UPDATE`,
  )) as unknown as Array<{
    id: string;
    tenant_id: string;
    status: string;
    last_saga_attempt: number;
  }>;
  const row = locked[0];
  if (!row) throw new Error(`enterState: order ${args.orderId} not found`);
  if (row.status !== args.fromStatus) {
    throw new Error(
      `enterState: order ${args.orderId} is in state ${row.status}, expected ${args.fromStatus}`,
    );
  }
  const nextAttempt = Number(row.last_saga_attempt) + 1;

  await tx
    .update(orders)
    .set({
      status: args.toStatus,
      lastSagaAttempt: nextAttempt,
      updatedAt: new Date(),
    })
    .where(eq(orders.id, args.orderId));

  await tx.insert(orderSagaEvents).values({
    tenantId: row.tenant_id,
    orderId: args.orderId,
    fromStatus: args.fromStatus,
    toStatus: args.toStatus,
    attemptN: nextAttempt,
    actor: args.actor,
    correlationId: args.correlationId ?? null,
    detail: args.detail ?? {},
  });

  return { attemptN: nextAttempt, tenantId: row.tenant_id };
}

// Stash arbitrary saga context onto the order row (e.g. payment intent
// id, hold ids, last failure reason). Merge-on-write so we don't blow
// away other keys.
export async function patchSagaContext(
  tx: Tx,
  orderId: string,
  patch: Record<string, unknown>,
) {
  await tx.execute(sql`
    UPDATE orders
       SET saga_context = saga_context || ${JSON.stringify(patch)}::jsonb,
           updated_at   = now()
     WHERE id = ${orderId}
  `);
}

export async function setPaymentIntentId(
  tx: Tx,
  orderId: string,
  intentId: string,
) {
  await tx
    .update(orders)
    .set({ paymentIntentId: intentId, updatedAt: new Date() })
    .where(eq(orders.id, orderId));
}

export async function findOrderByIntentId(tx: Tx, intentId: string) {
  const rows = await tx
    .select()
    .from(orders)
    .where(eq(orders.paymentIntentId, intentId))
    .limit(1);
  return rows[0];
}

// Bootstrap helper for the payment-webhook inbox processor. Calls the
// SECURITY DEFINER function from infra/postgres/004-helpers-and-grants/
// 0004_intent_lookup_helper.sql so we can learn the tenant_id of an
// order without enabling nucleus_owner in app code. The function is
// granted to nucleus_services and returns ONLY (order_id, tenant_id).
export async function findOrderTenantByIntent(
  tx: Tx,
  intentId: string,
): Promise<{ orderId: string; tenantId: string } | null> {
  const rows = (await tx.execute(
    sql`SELECT order_id, tenant_id FROM auth.find_order_tenant_by_intent(${intentId})`,
  )) as unknown as Array<{ order_id: string; tenant_id: string }>;
  const r = rows[0];
  return r ? { orderId: r.order_id, tenantId: r.tenant_id } : null;
}

// Webhook out-of-order absorber. Atomically:
//   1) re-reads the order's webhook_processed_seq
//   2) if incoming providerSeq <= processed_seq -> returns false (skip)
//   3) otherwise sets processed_seq = providerSeq and returns true
//
// Caller passes the result of step 2 into the saga decision tree:
//   false => mark inbox processed, return no-op success
//   true  => apply the webhook
//
// providerSeq=null bypasses the guard entirely (legacy gateway).
export async function tryAdvanceWebhookSeq(
  tx: Tx,
  orderId: string,
  providerSeq: number | null,
): Promise<boolean> {
  if (providerSeq == null) return true;
  const rows = (await tx.execute(sql`
    UPDATE orders
       SET webhook_processed_seq = ${providerSeq},
           updated_at = now()
     WHERE id = ${orderId}
       AND webhook_processed_seq < ${providerSeq}
    RETURNING id
  `)) as unknown as Array<{ id: string }>;
  return rows.length > 0;
}
