import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { tenantPolicies } from "./_rls";
import { tenants } from "./tenants";
import { events } from "./events";
import { venues } from "./venues";

export const eventReschedules = pgTable(
  "event_reschedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    status: text("status").notNull().default("open"),
    previousStartsAt: timestamp("previous_starts_at", {
      withTimezone: true,
    }).notNull(),
    previousEndsAt: timestamp("previous_ends_at", {
      withTimezone: true,
    }).notNull(),
    previousVenueId: uuid("previous_venue_id")
      .notNull()
      .references(() => venues.id),
    newStartsAt: timestamp("new_starts_at", {
      withTimezone: true,
    }).notNull(),
    newEndsAt: timestamp("new_ends_at", { withTimezone: true }).notNull(),
    newVenueId: uuid("new_venue_id")
      .notNull()
      .references(() => venues.id),
    refundDeadlineAt: timestamp("refund_deadline_at", {
      withTimezone: true,
    }).notNull(),
    refundWindowHours: integer("refund_window_hours").notNull(),
    fulfillmentVersion: integer("fulfillment_version"),
    ticketsRevokedFulfillment: integer("tickets_revoked_fulfillment"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("event_reschedules_event_id_idx").on(t.eventId),
    ...tenantPolicies("event_reschedules"),
  ],
).enableRLS();

export const selectEventRescheduleSchema = createSelectSchema(eventReschedules);
export const insertEventRescheduleSchema = createInsertSchema(eventReschedules);
