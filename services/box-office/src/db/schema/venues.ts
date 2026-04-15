// Platform-owned catalog. Venues are global; sections belong to venues.
// box-office holds a read-only projection synced from identity-core.
// No tenant_id, no RLS scoping by tenant — every authenticated user can read.
import { sql } from "drizzle-orm";
import {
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

export const venues = pgTable(
  "venues",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    country: text("country").notNull(),
    timezone: text("timezone").notNull(),
    tenantId: uuid("tenant_id"),
    ownerType: text("owner_type").notNull().default("platform"),
    version: integer("version").notNull().default(1),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("venues_slug_idx").on(t.slug),
    index("venues_city_idx").on(t.city),
    pgPolicy("venues_owner_access", {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy("venues_authenticated_read", {
      as: "permissive",
      to: "authenticated",
      for: "select",
      using: sql`true`,
    }),
    pgPolicy("venues_system_access", {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const sections = pgTable(
  "sections",
  {
    id: uuid("id").primaryKey(),
    venueId: uuid("venue_id")
      .notNull()
      .references(() => venues.id),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // 'reserved' | 'ga'
    capacity: text("capacity").notNull(), // numeric stored as text — only used for GA caps
    version: integer("version").notNull().default(1),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("sections_venue_id_idx").on(t.venueId),
    uniqueIndex("sections_venue_name_idx").on(t.venueId, t.name),
    pgPolicy("sections_owner_access", {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy("sections_authenticated_read", {
      as: "permissive",
      to: "authenticated",
      for: "select",
      using: sql`true`,
    }),
    pgPolicy("sections_system_access", {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const selectVenueSchema = createSelectSchema(venues);
export const insertVenueSchema = createInsertSchema(venues);
export const selectSectionSchema = createSelectSchema(sections);
export const insertSectionSchema = createInsertSchema(sections);
