// Hono middleware: verify the bearer JWT, stash the principal on
// c.var.principal. Service-token (x-service-token) callers are accepted
// here too — same chokepoint as the gRPC auth interceptor.
import type { MiddlewareHandler } from "hono";
import env from "../../config/env";
import { verifyJwt, type VerifiedPrincipal } from "../../lib/auth/jwt";
import { UnauthenticatedError } from "../../lib/errors";

export type HttpPrincipal =
  | { kind: "user"; user: VerifiedPrincipal }
  | { kind: "service"; service: string };

declare module "hono" {
  interface ContextVariableMap {
    principal: HttpPrincipal;
    correlationId: string;
    tenantId: string;
    actorUserId: string | null;
  }
}

export const authMiddleware: MiddlewareHandler = async (c, next) => {
  const svcToken = c.req.header("x-service-token");
  if (svcToken) {
    if (svcToken !== env.SERVICE_SHARED_SECRET) {
      throw new UnauthenticatedError("invalid service token");
    }
    const service = c.req.header("x-caller-service");
    if (!service) throw new UnauthenticatedError("missing x-caller-service");
    c.set("principal", { kind: "service", service });
    return next();
  }
  const auth = c.req.header("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) {
    throw new UnauthenticatedError("missing bearer token");
  }
  const user = await verifyJwt(auth.slice(7).trim());
  c.set("principal", { kind: "user", user });
  await next();
};
