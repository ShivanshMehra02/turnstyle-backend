// Staff JWT middleware for admin routes. Validates staff tokens issued by
// auth-gateway (cognito:groups contains `tenant:<uuid>:<role>`). Rejects
// buyer tokens. Extracts tenantId from X-Tenant-Id header.
//
// Dev fallback: accepts "dev-staff.<base64-json>" tokens with
// { tenant_id, user_id, roles: string[] }.

import type { MiddlewareHandler } from "hono";
import env from "@env";
import { verifyBuyerJwt } from "../../lib/auth/jwt";

const ALLOWED_ROLES = new Set(["admin"]);

export interface StaffClaims {
  tenantId: string;
  userId: string;
  roles: string[];
}

export const staffJwtMiddleware: MiddlewareHandler = async (c, next) => {
  const auth = c.req.header("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) {
    return c.json({ error: "missing bearer token" }, 401);
  }
  const token = auth.slice(7).trim();

  const tenantId = c.req.header("x-tenant-id");
  if (!tenantId) {
    return c.json({ error: "X-Tenant-Id header required" }, 400);
  }

  try {
    const claims = await resolveStaffToken(token, tenantId);
    if (!claims) {
      return c.json({ error: "staff token required" }, 403);
    }

    // Check caller has at least one admin-level role.
    const hasRole = claims.roles.some((r) => ALLOWED_ROLES.has(r));
    if (!hasRole) {
      return c.json({ error: "insufficient role" }, 403);
    }

    c.set("tenantId" as never, tenantId as never);
    c.set("userId" as never, claims.userId as never);
    c.set("staffRoles" as never, claims.roles as never);
    await next();
  } catch (err) {
    return c.json(
      { error: "invalid token", reason: (err as Error).message },
      401,
    );
  }
};

async function resolveStaffToken(
  token: string,
  tenantId: string,
): Promise<StaffClaims | null> {
  // Dev fallback: "dev-staff.<base64-json>"
  if (env.NODE_ENV !== "production" && token.startsWith("dev-staff.")) {
    const json = Buffer.from(token.slice(10), "base64").toString("utf8");
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return {
      tenantId: (parsed.tenant_id as string) || tenantId,
      userId: parsed.user_id as string,
      roles: (parsed.roles as string[]) ?? ["admin"],
    };
  }

  // Real JWT: verify via the same JWKS as buyer tokens, then check groups.
  const claims = await verifyBuyerJwt(token);
  // Staff tokens have groups like ["staff", "tenant:<uuid>:admin"].
  // Extract roles from matching tenant group entries.
  // Since verifyBuyerJwt doesn't expose groups, we re-parse the token
  // to inspect cognito:groups.
  const payload = JSON.parse(
    Buffer.from(token.split(".")[1], "base64").toString("utf8"),
  );
  const groups: string[] = payload["cognito:groups"] ?? [];

  // Must have 'staff' in groups — otherwise it's a buyer token.
  if (!groups.includes("staff")) {
    return null;
  }

  const roles: string[] = [];
  for (const g of groups) {
    if (g.startsWith(`tenant:${tenantId}:`)) {
      roles.push(g.split(":")[2]);
    }
  }
  // Platform admins bypass the tenant-specific check.
  if (groups.includes("platform-admin")) {
    roles.push("admin");
  }

  if (roles.length === 0) return null;

  return { tenantId, userId: claims.userId, roles };
}

export function makeDevStaffToken(claims: {
  tenant_id: string;
  user_id: string;
  roles: string[];
}): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64");
  return `dev-staff.${body}`;
}
