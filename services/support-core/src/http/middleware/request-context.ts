// Hono middleware: build a RequestContext-like view from the principal +
// the x-tenant-id header + correlation id. Stores tenantId / actorUserId /
// correlationId on c.var so route handlers can pass straight into
// withRequestContext.
//
// ── JWT contract ──
// Staff JWT: sub = user_id. Tenant from X-Tenant-Id header.
//   cognito:groups carries memberships but we don't parse them here;
//   RLS handles the access check.
// Buyer JWT: sub = auth_id. Tenant from X-Tenant-Id header.
//   support-core doesn't expose buyer-facing routes, but the
//   middleware tolerates buyer tokens for forward compatibility.
// Service-to-service: principal.kind = "service". No user actor.
import type { MiddlewareHandler } from "hono";
import { randomUUID } from "node:crypto";
import { PermissionError, ValidationError } from "../../lib/errors";

export const requestContextMiddleware: MiddlewareHandler = async (c, next) => {
  const principal = c.get("principal");
  const correlationId = c.req.header("x-correlation-id") ?? randomUUID();
  c.set("correlationId", correlationId);

  // Tenant id: required for all /v1/tickets routes, optional for /healthz.
  // We resolve here and let route handlers decide whether to require it via
  // a per-route check (cheaper than splitting the middleware).
  const tenantId = c.req.header("x-tenant-id") ?? "";
  c.set("tenantId", tenantId);

  if (principal.kind === "user") {
    c.set("actorUserId", principal.user.sub);
    // Tenant membership enforcement is handled by RLS, not middleware.
    // Even if a caller sends X-Tenant-Id for a tenant they don't belong
    // to, the RLS policies on the DB will return zero rows. This is
    // intentional: defense in depth with the DB as the authority.
  } else {
    c.set("actorUserId", null);
  }
  await next();
};

export function requireTenant(c: import("hono").Context): string {
  const t = c.get("tenantId");
  if (!t) throw new ValidationError("missing x-tenant-id header", "x-tenant-id");
  return t;
}

export function requireUserActor(c: import("hono").Context): string {
  const u = c.get("actorUserId");
  if (!u) throw new PermissionError("user actor required");
  return u;
}
