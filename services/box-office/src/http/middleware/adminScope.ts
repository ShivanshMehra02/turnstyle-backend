// Helper used by every /v1/admin/* handler to pick the right DB pool
// based on the staff context the middleware resolved.
//
//   platform admin, no target tenant  → owner pool (cross-tenant)
//   platform admin, targeted tenant    → withTenant(targetTenantId)
//   tenant staff                        → withTenant(jwtTenantId)
//
// The handler gets a tx and the effective tenantId (or null in the
// cross-tenant branch) so it can include `tenant_id` columns on inserts
// when the request targets a specific tenant.

import type { Context } from "hono";
import { createOwnerClient, withTenant, type Tx } from "../../db";

export interface AdminScopeResult<T> {
  tenantId: string | null; // null = cross-tenant owner scope
  result: T;
}

export async function adminScope<T>(
  c: Context,
  fn: (tx: Tx, tenantId: string | null) => Promise<T>,
): Promise<T> {
  const isPlatformAdmin = c.get("isPlatformAdmin" as never) as boolean;
  const tenantId = c.get("tenantId" as never) as string | null;

  if (isPlatformAdmin && !tenantId) {
    return createOwnerClient((tx) => fn(tx, null));
  }
  if (!tenantId) {
    // Tenant staff with no jwtTenantId is a middleware bug — the
    // middleware is supposed to 403 before we ever reach a handler.
    throw new Error("adminScope: missing tenantId for tenant-scoped staff");
  }
  return withTenant({ tenantId }, (tx) => fn(tx, tenantId));
}

// Returns the tenantId a write should use. For tenant-scoped writes
// this is the effective tenant. For cross-tenant platform-admin ops
// the caller must supply the tenant explicitly (usually from the
// payload — e.g. "create an event for tenant X"). Errors if neither
// is present.
export function requireWriteTenant(
  c: Context,
  payloadTenantId?: string,
): string {
  const tenantId = c.get("tenantId" as never) as string | null;
  if (tenantId) return tenantId;
  if (payloadTenantId) return payloadTenantId;
  throw new Error(
    "write requires a target tenant: supply X-Tenant-Id or include tenant_id in the body",
  );
}
