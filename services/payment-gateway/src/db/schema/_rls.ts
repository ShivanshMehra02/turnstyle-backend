// payment-gateway is a vendor-boundary service. It has NO tenant concept
// (Stripe doesn't know about Nucleus tenants). The three-role model still
// exists for migration parity, but policies are simple: nucleus_owner has
// full access, nucleus_services has full access (it's the only caller),
// and `authenticated` has no access at all (no human ever talks to this DB).
import { sql } from "drizzle-orm";
import { pgPolicy } from "drizzle-orm/pg-core";

export function vendorBoundaryPolicies(tableName: string) {
  return [
    pgPolicy(`${tableName}_owner_access`, {
      as: "permissive",
      to: "nucleus_owner",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
    pgPolicy(`${tableName}_system_access`, {
      as: "permissive",
      to: "nucleus_services",
      for: "all",
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ];
}
