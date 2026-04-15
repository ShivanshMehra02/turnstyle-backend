// Events: tenant-owned. Each event references a platform venue.
// Tiers are per-event, carry the price. event_tier_sections joins
// physical sections to logical tiers for THIS event.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { tenantPolicies } from "./_rls";
import { sections, venues } from "./venues";
import { tenants } from "./tenants";

export const events = pgTable(
  "events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    venueId: uuid("venue_id")
      .notNull()
      .references(() => venues.id),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("draft"), // draft | on_sale | sold_out | cancelled | completed
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    salesOpenAt: timestamp("sales_open_at", { withTimezone: true }),
    salesCloseAt: timestamp("sales_close_at", { withTimezone: true }),
    currency: text("currency").notNull().default("USD"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    uniqueIndex("events_tenant_slug_idx").on(t.tenantId, t.slug),
    index("events_tenant_id_idx").on(t.tenantId),
    index("events_venue_id_idx").on(t.venueId),
    index("events_status_idx").on(t.status),
    index("events_starts_at_idx").on(t.startsAt),
    ...tenantPolicies("events"),
  ],
).enableRLS();

export const eventTiers = pgTable(
  "event_tiers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // 'GA', 'VIP', 'Floor'
    kind: text("kind").notNull(), // 'reserved' | 'ga'
    priceCents: bigint("price_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    // GA-only: total seats issuable. NULL for reserved tiers.
    gaCapacity: integer("ga_capacity"),
    // Display ordering on the catalog page.
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("event_tiers_event_name_idx").on(t.eventId, t.name),
    index("event_tiers_tenant_id_idx").on(t.tenantId),
    index("event_tiers_event_id_idx").on(t.eventId),
    ...tenantPolicies("event_tiers"),
  ],
).enableRLS();

// Per-event mapping from a physical section to a logical tier.
// Reserved tiers only — GA tiers leave this empty and use ga_capacity.
export const eventTierSections = pgTable(
  "event_tier_sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    tierId: uuid("tier_id")
      .notNull()
      .references(() => eventTiers.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id),
  },
  (t) => [
    uniqueIndex("event_tier_sections_event_section_idx").on(
      t.eventId,
      t.sectionId,
    ),
    index("event_tier_sections_tier_id_idx").on(t.tierId),
    index("event_tier_sections_tenant_id_idx").on(t.tenantId),
    ...tenantPolicies("event_tier_sections"),
  ],
).enableRLS();

export const selectEventSchema = createSelectSchema(events);
export const insertEventSchema = createInsertSchema(events);
export const selectEventTierSchema = createSelectSchema(eventTiers);
export const insertEventTierSchema = createInsertSchema(eventTiers);
export const selectEventTierSectionSchema = createSelectSchema(eventTierSections);
export const insertEventTierSectionSchema = createInsertSchema(eventTierSections);
