// Payment intents and charges. Stripe-shaped, Nucleus-agnostic.
//
// A PaymentIntent is created by box-office-api via POST /v1/payment_intents.
// It moves through:
//   requires_payment_method -> requires_confirmation -> processing -> succeeded
//                                                                 \-> failed
// or stays in `processing` for the pending-resolve simulated flow.
//
// Each successful intent produces a Charge row. Refunds reference charges.
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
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

export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicId: text("public_id").notNull(), // 'pi_test_...'
    // Stripe-shaped client secret. Returned by POST /v1/payment_intents
    // and is the credential the hosted page implicitly uses (the URL
    // contains the public id, the client secret is the API-side handle).
    clientSecret: text("client_secret").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    // Caller-supplied id for de-duping POSTs (Stripe's Idempotency-Key header).
    idempotencyKey: text("idempotency_key"),
    status: text("status").notNull().default("requires_payment_method"),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    // Test header from intent creation; controls how the simulated hosted
    // page resolves. See SETUP.md for the dropdown options.
    simulatedBehavior: text("simulated_behavior").notNull().default("random"),
    // Caller-supplied URL the hosted page redirects to after submit.
    returnUrl: text("return_url").notNull(),
    // Caller's free-form metadata (Stripe-style). box-office stores
    // { order_id, attempt_n } here so the webhook receiver can correlate.
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("payment_intents_public_id_idx").on(t.publicId),
    uniqueIndex("payment_intents_idempotency_key_idx").on(
      t.accountId,
      t.idempotencyKey,
    ),
    index("payment_intents_account_id_idx").on(t.accountId),
    index("payment_intents_status_idx").on(t.status),
    ...vendorBoundaryPolicies("payment_intents"),
  ],
).enableRLS();

export const charges = pgTable(
  "charges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicId: text("public_id").notNull(), // 'ch_test_...'
    paymentIntentId: uuid("payment_intent_id")
      .notNull()
      .references(() => paymentIntents.id),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    status: text("status").notNull(), // 'succeeded' | 'failed'
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    amountRefundedCents: bigint("amount_refunded_cents", { mode: "number" })
      .notNull()
      .default(0),
    currency: text("currency").notNull(),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("charges_public_id_idx").on(t.publicId),
    index("charges_payment_intent_id_idx").on(t.paymentIntentId),
    index("charges_account_id_idx").on(t.accountId),
    ...vendorBoundaryPolicies("charges"),
  ],
).enableRLS();

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicId: text("public_id").notNull(), // 're_test_...'
    chargeId: uuid("charge_id")
      .notNull()
      .references(() => charges.id),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    idempotencyKey: text("idempotency_key"),
    status: text("status").notNull(), // 'pending' | 'succeeded' | 'failed'
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    reason: text("reason"),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("refunds_public_id_idx").on(t.publicId),
    uniqueIndex("refunds_idempotency_key_idx").on(
      t.accountId,
      t.idempotencyKey,
    ),
    index("refunds_charge_id_idx").on(t.chargeId),
    index("refunds_status_idx").on(t.status),
    ...vendorBoundaryPolicies("refunds"),
  ],
).enableRLS();

export const selectPaymentIntentSchema = createSelectSchema(paymentIntents);
export const insertPaymentIntentSchema = createInsertSchema(paymentIntents);
export const selectChargeSchema = createSelectSchema(charges);
export const insertChargeSchema = createInsertSchema(charges);
export const selectRefundSchema = createSelectSchema(refunds);
export const insertRefundSchema = createInsertSchema(refunds);
