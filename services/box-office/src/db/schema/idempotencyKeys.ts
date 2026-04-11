// Per-service idempotency table. One row per (tenant, scope, key).
//
// `scope` namespaces keys by surface so the same client-generated key cannot
// collide across endpoints — e.g. 'http:POST /orders' vs 'grpc:SyncTenant'.
// `request_hash` lets us reject replays that reuse the same key with a
// different body (returning a conflict instead of the cached response).
//
// Lookups + inserts MUST happen inside the same transaction as the handler's
// write. Replay returns the stored response verbatim; see
// src/lib/idempotency/store.ts.
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicies } from "./_rls";
import { tenants } from "./tenants";

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.scope, t.key] }),
    index("idempotency_keys_created_at_idx").on(t.createdAt),
    ...tenantPolicies("idempotency_keys"),
  ],
).enableRLS();
