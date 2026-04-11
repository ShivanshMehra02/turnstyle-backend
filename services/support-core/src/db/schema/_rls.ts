// Shared RLS policy builders. See box-office/src/db/schema/_rls.ts for the
// canonical comment — same three-policy template across every Drizzle service.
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
