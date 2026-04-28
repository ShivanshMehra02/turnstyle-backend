// The order saga lives here. Every state transition is written by
// box-office-api and ONLY by box-office-api. fulfillment-core never
// touches this table.
//
// State machine (see docs/state-machines/ORDERS_STATE_MACHINE.md):
//   pending
//     -> awaiting_payment
//     -> payment_pending  <-> payment_succeeded -> issued
//                        -> payment_failed
//                        -> pending_resolution -> issued
//                                              -> failed_post_payment
//     -> refund_requested -> refunded
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { tenantPolicies } from "./_rls";
import { tenants } from "./tenants";
import { buyers } from "./buyers";
import { events, eventTiers } from "./events";

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    buyerId: uuid("buyer_id")
      .notNull()
      .references(() => buyers.id),
    status: text("status").notNull().default("pending"),
    // Money totals are denormalized at order time so refunds reference frozen amounts.
    subtotalCents: bigint("subtotal_cents", { mode: "number" })
      .notNull()
      .default(0),
    feeCents: bigint("fee_cents", { mode: "number" }).notNull().default(0),
    totalCents: bigint("total_cents", { mode: "number" }).notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    // Linked to payments-gateway. Set when /pay is called. Source of truth lives
    // in payments-gateway; this is just the local handle.
    paymentIntentId: text("payment_intent_id"),
    // Saga bookkeeping
    holdsExpireAt: timestamp("holds_expire_at", { withTimezone: true }),
    paymentDeadlineAt: timestamp("payment_deadline_at", { withTimezone: true }),
    // Last successfully-applied saga attempt number — used by guard reads
    // to skip stale BullMQ jobs.
    lastSagaAttempt: integer("last_saga_attempt").notNull().default(0),
    // Free-form context the saga can stash (e.g. last failure reason,
    // resolved-by-worker timestamp). Read by interview candidates as
    // "what does this saga remember between attempts?"
    sagaContext: jsonb("saga_context").notNull().default(sql`'{}'::jsonb`),
    // Highest provider_seq we've applied from a payment-gateway webhook.
    // Out-of-order deliveries are absorbed by the version guard in
    // applyPaymentWebhook: any inbox row with provider_seq <= this value
    // is no-op'd. NULL provider_seq inbox rows (legacy gateway, missing
    // sequence) bypass the guard.
    webhookProcessedSeq: bigint("webhook_processed_seq", { mode: "number" })
      .notNull()
      .default(0),
    // Set by the email worker after it builds and "sends" the ticket
    // confirmation email. Guard-read: the worker skips orders that
    // already have this timestamp set.
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    /** Set while an event reschedule refund window is open; cleared after finalize. */
    reschedulePendingUntil: timestamp("reschedule_pending_until", {
      withTimezone: true,
    }),
    version: bigint("version", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("orders_tenant_id_idx").on(t.tenantId),
    index("orders_event_id_idx").on(t.eventId),
    index("orders_buyer_id_idx").on(t.buyerId),
    index("orders_status_idx").on(t.status),
    index("orders_payment_intent_id_idx").on(t.paymentIntentId),
    index("orders_holds_expire_at_idx").on(t.holdsExpireAt),
    ...tenantPolicies("orders"),
  ],
).enableRLS();

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    tierId: uuid("tier_id")
      .notNull()
      .references(() => eventTiers.id),
    // Reserved tiers: array of seat ids reserved by fulfillment-core.
    // GA tiers: NULL.
    seatIds: jsonb("seat_ids"),
    // GA tiers: count purchased. Reserved: NULL (use seat_ids length).
    gaQuantity: integer("ga_quantity"),
    unitPriceCents: bigint("unit_price_cents", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
    lineTotalCents: bigint("line_total_cents", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("order_items_order_id_idx").on(t.orderId),
    index("order_items_tier_id_idx").on(t.tierId),
    index("order_items_tenant_id_idx").on(t.tenantId),
    ...tenantPolicies("order_items"),
  ],
).enableRLS();

// Append-only audit of every saga state transition. The single richest
// artifact for round-1 candidates tracing the saga.
export const orderSagaEvents = pgTable(
  "order_saga_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    attemptN: integer("attempt_n").notNull(),
    actor: text("actor").notNull(), // 'http' | 'webhook' | 'worker:hold-expiry' | ...
    correlationId: text("correlation_id"),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("order_saga_events_order_id_idx").on(t.orderId),
    index("order_saga_events_tenant_id_idx").on(t.tenantId),
    index("order_saga_events_correlation_id_idx").on(t.correlationId),
    ...tenantPolicies("order_saga_events"),
  ],
).enableRLS();

// Inbox of webhook deliveries from payments-gateway. Idempotency-key is
// the gateway's delivery id; we de-dup before processing. Body is kept
// raw for replay during interview demos.
export const paymentWebhookInbox = pgTable(
  "payment_webhook_inbox",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    deliveryId: text("delivery_id").notNull(),
    // Resolved AFTER signature verification + payment_intent_id → orders lookup.
    // Nullable on insert; the inbox processor populates it before handing the
    // row off to a tenant-scoped saga step. Once set, RLS policies on
    // downstream reads work via the standard auth.get_tenant_id() path.
    tenantId: uuid("tenant_id"),
    paymentIntentId: text("payment_intent_id"),
    eventType: text("event_type").notNull(), // 'payment_intent.succeeded' etc
    // Provider sequence number, monotonic per payment_intent. NULL means
    // the gateway didn't include one — we still process the event but
    // the version-guard absorbs nothing (the receiver is responsible for
    // refusing dupes via delivery_id).
    providerSeq: bigint("provider_seq", { mode: "number" }),
    payload: jsonb("payload").notNull(),
    signature: text("signature").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    processingError: text("processing_error"),
  },
  (t) => [
    uniqueIndex("payment_webhook_inbox_delivery_id_idx").on(t.deliveryId),
    index("payment_webhook_inbox_intent_id_idx").on(t.paymentIntentId),
    index("payment_webhook_inbox_processed_at_idx").on(t.processedAt),
    index("payment_webhook_inbox_tenant_id_idx").on(t.tenantId),
    // Webhook receiver runs as nucleus_services with no tenant context yet
    // (the tenant is resolved AFTER signature verification + intent lookup).
    // So this table is service-only.
    pgPolicy("payment_webhook_inbox_owner_access", {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy("payment_webhook_inbox_system_access", {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const selectOrderSchema = createSelectSchema(orders);
export const insertOrderSchema = createInsertSchema(orders);
export const selectOrderItemSchema = createSelectSchema(orderItems);
export const insertOrderItemSchema = createInsertSchema(orderItems);
export const selectOrderSagaEventSchema = createSelectSchema(orderSagaEvents);
export const insertOrderSagaEventSchema = createInsertSchema(orderSagaEvents);
export const selectPaymentWebhookInboxSchema = createSelectSchema(paymentWebhookInbox);
export const insertPaymentWebhookInboxSchema = createInsertSchema(paymentWebhookInbox);
