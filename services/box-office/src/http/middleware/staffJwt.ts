// Staff JWT middleware for /v1/admin/* routes. Validates staff tokens
// issued by auth-gateway.
//
// ── Canonical scoping rule ──
//
// Turnstyle platform admins (JWT groups include `platform-admin`) act
// in owner scope across tenants. They MAY supply X-Tenant-Id to target
// an admin op at a specific tenant; otherwise the handler runs against
// the whole platform via the owner pool.
//
// Tenant staff (JWT groups include `tenant:<uuid>:<role>`) act only
// within their own tenant. X-Tenant-Id is IGNORED — the tenant comes
// from the JWT group so staff cannot impersonate another tenant by
// flipping a header.
//
// What the middleware sets on c.var:
//   userId            — from JWT sub
//   staffRoles        — matched role strings (e.g. ["admin"])
//   isPlatformAdmin   — true if the JWT carries `platform-admin`
//   jwtTenantId       — tenant-staff only (the tenant from the JWT group)
//   targetTenantId    — platform-admin only; set iff X-Tenant-Id was
//                       provided AND is not the admin tenant itself.
//   tenantId          — resolved effective tenant (targetTenantId or
//                       jwtTenantId). Undefined for platform-admin
//                       operating in cross-tenant owner scope.
//
// Dev fallback: accepts "dev-staff.<base64-json>" tokens with
//   { tenant_id, user_id, roles: string[], platform_admin?: boolean }.

import type { MiddlewareHandler } from "hono";
import env from "@env";
import { verifyBuyerJwt } from "../../lib/auth/jwt";

const ALLOWED_ROLES = new Set(["admin"]);

export interface StaffContext {
  userId: string;
  roles: string[];
  isPlatformAdmin: boolean;
  jwtTenantId: string | null; // null for platform admin
  targetTenantId: string | null; // admin-only opt-in
  tenantId: string | null; // effective tenant (null = cross-tenant owner scope)
}

export const staffJwtMiddleware: MiddlewareHandler = async (c, next) => {
  const auth = c.req.header("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) {
    return c.json({ error: "missing bearer token" }, 401);
  }
  const token = auth.slice(7).trim();

  try {
    const ctx = await resolveStaffContext(token, c.req.header("x-tenant-id"));
    if (!ctx) {
      return c.json({ error: "staff token required" }, 403);
    }

    const hasRole = ctx.roles.some((r) => ALLOWED_ROLES.has(r));
    if (!hasRole) {
      return c.json({ error: "insufficient role" }, 403);
    }

    c.set("userId" as never, ctx.userId as never);
    c.set("staffRoles" as never, ctx.roles as never);
    c.set("isPlatformAdmin" as never, ctx.isPlatformAdmin as never);
    c.set("jwtTenantId" as never, ctx.jwtTenantId as never);
    c.set("targetTenantId" as never, ctx.targetTenantId as never);
    // `tenantId` is the effective tenant for tenant-scoped ops — for
    // platform admins in cross-tenant mode it's null, which signals
    // "use the owner pool" to downstream handlers via adminScope().
    c.set("tenantId" as never, ctx.tenantId as never);
    await next();
  } catch (err) {
    return c.json(
      { error: "invalid token", reason: (err as Error).message },
      401,
    );
  }
};

async function resolveStaffContext(
  token: string,
  xTenantIdHeader: string | undefined,
): Promise<StaffContext | null> {
  // Dev fallback: "dev-staff.<base64-json>"
  if (env.NODE_ENV !== "production" && token.startsWith("dev-staff.")) {
    const json = Buffer.from(token.slice(10), "base64").toString("utf8");
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const isPlatformAdmin =
      Boolean(parsed.platform_admin)
      || (typeof parsed.tenant_id === "string"
        && parsed.tenant_id === env.ADMIN_TENANT_ID);
    const roles = (parsed.roles as string[]) ?? ["admin"];
    const userId = String(parsed.user_id ?? "");

    if (isPlatformAdmin) {
      return buildPlatformAdminContext(userId, roles, xTenantIdHeader);
    }
    const jwtTenantId = String(parsed.tenant_id ?? "");
    if (!jwtTenantId) return null;
    return {
      userId,
      roles,
      isPlatformAdmin: false,
      jwtTenantId,
      targetTenantId: null,
      tenantId: jwtTenantId,
    };
  }

  // Real JWT: verify via JWKS. The buyer verifier is fine here — we
  // re-parse groups manually below.
  const claims = await verifyBuyerJwt(token);
  const payload = JSON.parse(
    Buffer.from(token.split(".")[1]!, "base64").toString("utf8"),
  );
  const groups: string[] = payload["cognito:groups"] ?? [];

  if (!groups.includes("staff")) return null;

  const isPlatformAdmin = groups.includes("platform-admin");

  if (isPlatformAdmin) {
    return buildPlatformAdminContext(claims.userId, ["admin"], xTenantIdHeader);
  }

  // Tenant staff: derive tenantId from the first tenant:<uuid>:<role>
  // group and collect roles. X-Tenant-Id is IGNORED.
  let jwtTenantId: string | null = null;
  const roles: string[] = [];
  for (const g of groups) {
    if (!g.startsWith("tenant:")) continue;
    const [, uuid, role] = g.split(":");
    if (!uuid || !role) continue;
    if (!jwtTenantId) jwtTenantId = uuid;
    if (uuid === jwtTenantId) roles.push(role);
  }
  if (!jwtTenantId || roles.length === 0) return null;

  return {
    userId: claims.userId,
    roles,
    isPlatformAdmin: false,
    jwtTenantId,
    targetTenantId: null,
    tenantId: jwtTenantId,
  };
}

function buildPlatformAdminContext(
  userId: string,
  roles: string[],
  xTenantIdHeader: string | undefined,
): StaffContext {
  // Platform admins default to cross-tenant (owner scope). They opt in
  // to a tenant-scoped op by supplying X-Tenant-Id. Supplying the admin
  // tenant's own id is treated the same as "no target" — the admin
  // tenant is a stub for platform-level writes, not a real tenant.
  const target = xTenantIdHeader?.trim();
  const targetTenantId =
    target && target !== env.ADMIN_TENANT_ID ? target : null;
  return {
    userId,
    roles,
    isPlatformAdmin: true,
    jwtTenantId: null,
    targetTenantId,
    tenantId: targetTenantId,
  };
}

export function makeDevStaffToken(claims: {
  tenant_id: string;
  user_id: string;
  roles: string[];
  platform_admin?: boolean;
}): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64");
  return `dev-staff.${body}`;
}
