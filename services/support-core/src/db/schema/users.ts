// Local projection of users (organizer staff). Used to assign tickets to
// agents. Identity-core is authoritative; updated via SyncUser.
//
// Buyers also need a projection here so DISPUTE / REFUND_FAILURE tickets
// can be filed against a specific buyer. Buyers are global (no tenant_id).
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
import { tenantPolicies } from "./_rls";
import { tenants } from "./tenants";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    authId: text("auth_id").notNull(),
    role: text("role").notNull().default("agent"), // 'admin' | 'agent' | 'viewer'
    version: bigint("version", { mode: "number" }).notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("users_tenant_email_idx").on(t.tenantId, t.email),
    uniqueIndex("users_auth_id_idx").on(t.authId),
    index("users_tenant_id_idx").on(t.tenantId),
    index("users_role_idx").on(t.role),
    ...tenantPolicies("users"),
  ],
).enableRLS();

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
  },
  (t) => [
    uniqueIndex("buyers_email_idx").on(t.email),
    uniqueIndex("buyers_auth_id_idx").on(t.authId),
    pgPolicy("buyers_owner_access", {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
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

export const selectUserSchema = createSelectSchema(users);
export const insertUserSchema = createInsertSchema(users);
export const selectBuyerSchema = createSelectSchema(buyers);
export const insertBuyerSchema = createInsertSchema(buyers);
