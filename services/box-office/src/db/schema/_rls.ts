// Shared RLS policy builders. Every tenant-scoped table in this service
// gets the same three-policy template:
//   1. nucleus_owner -> full access (migrations, admin scripts)
//   2. authenticated -> rows whose tenant_id is in the user's memberships
//   3. nucleus_services -> rows whose tenant_id matches auth.get_tenant_id()
//
// Pass the result of `tenantPolicies("table_name")` directly into a
// pgTable's extra-config callback alongside indexes.
import { sql } from "drizzle-orm";
import { pgPolicy } from "drizzle-orm/pg-core";

export function tenantPolicies(tableName: string) {
  return [
    pgPolicy(`${tableName}_owner_access`, {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy(`${tableName}_authenticated_access`, {
      as: "permissive",
      to: "authenticated",
      for: "all",
      using: sql`tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))`,
      withCheck: sql`tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))`,
    }),
    pgPolicy(`${tableName}_system_access`, {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`tenant_id = auth.get_tenant_id()`,
      withCheck: sql`tenant_id = auth.get_tenant_id()`,
    }),
  ];
}
