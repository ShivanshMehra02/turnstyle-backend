// Hono middleware: build a RequestContext-like view from the principal +
// the x-tenant-id header + correlation id. Stores tenantId / actorUserId /
// correlationId on c.var so route handlers can pass straight into
// withRequestContext.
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
    // We could enforce that the user is actually a member of the tenant
    // here by hitting auth.user_tenant_ids() — leaving as a TODO; the RLS
    // policies will block access at the DB layer if not.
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
