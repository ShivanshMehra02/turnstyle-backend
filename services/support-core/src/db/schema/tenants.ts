// Local projection of tenants. Identity-core is authoritative.
// support-core MUST be the first SyncTenant target so the bootstrapping
// fallback (file ticket on N-retry failure of subsequent sync targets)
// has somewhere to write. See docs/architecture/STATE_SYNC.md.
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

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    version: bigint("version", { mode: "number" }).notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("tenants_name_idx").on(t.name),
    index("tenants_status_idx").on(t.status),
    pgPolicy("tenants_owner_access", {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy("tenants_authenticated_access", {
      as: "permissive",
      to: "authenticated",
      for: "all",
      using: sql`id = any (select * from auth.user_tenant_ids(auth.get_user_id()))`,
      withCheck: sql`id = any (select * from auth.user_tenant_ids(auth.get_user_id()))`,
    }),
    pgPolicy("tenants_system_access", {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`id = auth.get_tenant_id()`,
      withCheck: sql`id = auth.get_tenant_id()`,
    }),
  ],
).enableRLS();

export const selectTenantSchema = createSelectSchema(tenants);
export const insertTenantSchema = createInsertSchema(tenants);
