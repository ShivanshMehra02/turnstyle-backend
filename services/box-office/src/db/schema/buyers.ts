// Local projection of buyers. Source of truth lives in identity-core.
// Buyers are GLOBAL (no tenant_id) — they buy across organizers.
// Updated via TenantSyncService.SyncBuyer gRPC calls.
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

export const buyers = pgTable(
  "buyers",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    displayName: text("display_name"),
    authId: text("auth_id").notNull(),
    version: bigint("version", { mode: "number" }).notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("buyers_email_idx").on(t.email),
    uniqueIndex("buyers_auth_id_idx").on(t.authId),
    index("buyers_synced_at_idx").on(t.syncedAt),
    // No tenant scoping — buyers are global. Owner sees all; authenticated
    // (a buyer-token JWT) can read its own row; nucleus_services full read.
    pgPolicy("buyers_owner_access", {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy("buyers_self_access", {
      as: "permissive",
      to: "authenticated",
      for: "select",
      using: sql`auth_id = auth.get_user_id()::text`,
    }),
    pgPolicy("buyers_system_access", {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const selectBuyerSchema = createSelectSchema(buyers);
export const insertBuyerSchema = createInsertSchema(buyers);
