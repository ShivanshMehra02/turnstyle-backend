// Webhook endpoints (per account) and the outbound delivery worker queue.
// Each delivery is HMAC-signed with the endpoint's secret. Failed deliveries
// retry with exponential backoff and land in DLQ after N attempts.
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { vendorBoundaryPolicies } from "./_rls";
import { accounts } from "./api_keys";

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicId: text("public_id").notNull(), // 'we_test_...'
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    // HMAC signing secret. The receiver verifies signatures with this.
    secret: text("secret").notNull(),
    // Subscribed event types (Stripe-style: ['payment_intent.succeeded', ...]).
    enabledEvents: jsonb("enabled_events").notNull(),
    isActive: text("is_active").notNull().default("true"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("webhook_endpoints_public_id_idx").on(t.publicId),
    index("webhook_endpoints_account_id_idx").on(t.accountId),
    ...vendorBoundaryPolicies("webhook_endpoints"),
  ],
).enableRLS();

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicId: text("public_id").notNull(), // 'evt_test_...'
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("pending"), // pending | delivering | delivered | failed | dead
    attemptCount: integer("attempt_count").notNull().default(0),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastResponseStatus: integer("last_response_status"),
    lastResponseBody: text("last_response_body"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    deadAt: timestamp("dead_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("webhook_deliveries_public_id_idx").on(t.publicId),
    index("webhook_deliveries_endpoint_id_idx").on(t.endpointId),
    index("webhook_deliveries_status_idx").on(t.status),
    index("webhook_deliveries_next_attempt_at_idx").on(t.nextAttemptAt),
    ...vendorBoundaryPolicies("webhook_deliveries"),
  ],
).enableRLS();

export const selectWebhookEndpointSchema = createSelectSchema(webhookEndpoints);
export const insertWebhookEndpointSchema = createInsertSchema(webhookEndpoints);
export const selectWebhookDeliverySchema = createSelectSchema(webhookDeliveries);
export const insertWebhookDeliverySchema = createInsertSchema(webhookDeliveries);
