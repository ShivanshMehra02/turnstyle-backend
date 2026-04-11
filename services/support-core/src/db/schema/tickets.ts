// Tickets, comments, audit events. Tenant-scoped.
//
// Categories (mirror SupportService.TicketCategory enum):
//   refund_failure | payment_stuck | manual_review | data_correction
//   dispute | tenant_provisioning_failure | other
//
// Tickets can be filed by humans (an agent or organizer admin) OR by
// other services (most refund/payment tickets are auto-filed by the saga).
// We capture the source via `filed_by_kind` so the AI-review round can
// notice if a candidate's new endpoint forgets to set it.
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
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
import { buyers, users } from "./users";

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // Human-readable ticket number, unique per tenant. e.g. T-000123.
    publicId: text("public_id").notNull(),
    category: text("category").notNull(),
    severity: text("severity").notNull().default("normal"), // low | normal | high | urgent
    status: text("status").notNull().default("open"), // open | in_progress | waiting_user | resolved | closed
    title: text("title").notNull(),
    description: text("description"),
    // Who filed it. 'service' tickets carry the service name in `filed_by_service`.
    filedByKind: text("filed_by_kind").notNull(), // 'user' | 'service'
    filedByUserId: uuid("filed_by_user_id").references(() => users.id),
    filedByService: text("filed_by_service"),
    // Optional refs to the source of the issue.
    relatedOrderId: uuid("related_order_id"),
    relatedPaymentIntentId: text("related_payment_intent_id"),
    relatedBuyerId: uuid("related_buyer_id").references(() => buyers.id),
    // Current assignee (an agent in this tenant).
    assignedUserId: uuid("assigned_user_id").references(() => users.id),
    // SLA tracking — when the ticket should be acknowledged / resolved by.
    slaAckDueAt: timestamp("sla_ack_due_at", { withTimezone: true }),
    slaResolveDueAt: timestamp("sla_resolve_due_at", { withTimezone: true }),
    ackedAt: timestamp("acked_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    version: bigint("version", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("tickets_tenant_public_id_idx").on(t.tenantId, t.publicId),
    index("tickets_tenant_id_idx").on(t.tenantId),
    index("tickets_status_idx").on(t.status),
    index("tickets_category_idx").on(t.category),
    index("tickets_assigned_user_id_idx").on(t.assignedUserId),
    index("tickets_related_order_id_idx").on(t.relatedOrderId),
    index("tickets_sla_resolve_due_at_idx").on(t.slaResolveDueAt),
    ...tenantPolicies("tickets"),
  ],
).enableRLS();

export const ticketComments = pgTable(
  "ticket_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    authorKind: text("author_kind").notNull(), // 'user' | 'service' | 'buyer'
    authorUserId: uuid("author_user_id").references(() => users.id),
    authorBuyerId: uuid("author_buyer_id").references(() => buyers.id),
    authorService: text("author_service"),
    body: text("body").notNull(),
    isInternal: text("is_internal").notNull().default("false"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ticket_comments_ticket_id_idx").on(t.ticketId),
    index("ticket_comments_tenant_id_idx").on(t.tenantId),
    ...tenantPolicies("ticket_comments"),
  ],
).enableRLS();

// Append-only audit log of every ticket lifecycle event. Read by the
// ListTicketEvents RPC. The interview round-1 candidate may be asked
// "show me how a refund-failure ticket gets filed and resolved" — this
// table is the answer.
export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(), // 'created' | 'status_changed' | 'assigned' | 'commented' | 'sla_breached' | ...
    actorKind: text("actor_kind").notNull(), // 'user' | 'service' | 'system'
    actorUserId: uuid("actor_user_id").references(() => users.id),
    actorService: text("actor_service"),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    correlationId: text("correlation_id"),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ticket_events_ticket_id_idx").on(t.ticketId),
    index("ticket_events_tenant_id_idx").on(t.tenantId),
    index("ticket_events_event_type_idx").on(t.eventType),
    index("ticket_events_correlation_id_idx").on(t.correlationId),
    ...tenantPolicies("ticket_events"),
  ],
).enableRLS();

export const selectTicketSchema = createSelectSchema(tickets);
export const insertTicketSchema = createInsertSchema(tickets);
export const selectTicketCommentSchema = createSelectSchema(ticketComments);
export const insertTicketCommentSchema = createInsertSchema(ticketComments);
export const selectTicketEventSchema = createSelectSchema(ticketEvents);
export const insertTicketEventSchema = createInsertSchema(ticketEvents);
