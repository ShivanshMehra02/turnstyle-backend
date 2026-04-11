// API keys callers use to authenticate to payment-gateway. Stripe-shaped:
// `pk_test_...` for client-readable keys, `sk_test_...` for server keys.
// Each key belongs to an "account" — a logical caller bucket. In real
// Stripe these map to merchants; here, callers are nucleus tenants but
// the gateway only knows them as opaque account ids.
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { vendorBoundaryPolicies } from "./_rls";

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Stripe-style external id like 'acct_test_abc123'.
    publicId: text("public_id").notNull(),
    displayName: text("display_name").notNull(),
    livemode: text("livemode").notNull().default("false"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("accounts_public_id_idx").on(t.publicId),
    ...vendorBoundaryPolicies("accounts"),
  ],
).enableRLS();

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    // 'pk_test_...' or 'sk_test_...'. We store the prefix for fast lookup
    // and the bcrypt'd full key.
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    kind: text("kind").notNull(), // 'publishable' | 'secret'
    livemode: text("livemode").notNull().default("false"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("api_keys_key_prefix_idx").on(t.keyPrefix),
    index("api_keys_account_id_idx").on(t.accountId),
    index("api_keys_revoked_at_idx").on(t.revokedAt),
    ...vendorBoundaryPolicies("api_keys"),
  ],
).enableRLS();

export const selectAccountSchema = createSelectSchema(accounts);
export const insertAccountSchema = createInsertSchema(accounts);
export const selectApiKeySchema = createSelectSchema(apiKeys);
export const insertApiKeySchema = createInsertSchema(apiKeys);
