// Validate the proto-level RequestContext and cross-check it against the
// authenticated principal. The handler runs only if both agree on tenant +
// actor identity.
//
// Per docs/architecture/GRPC_CONVENTIONS.md every mutating RPC carries a
// RequestContext as the first field. Read RPCs (Get*, List*) MAY skip
// idempotency_key validation but must still carry tenant_id + actor_id +
// correlation_id.
import type { RequestContext } from "../types";
import { PermissionError, ValidationError } from "../../lib/errors";
import type { Principal } from "./auth";

export interface ResolvedContext {
  tenantId: string;
  actorUserId: string | null;
  correlationId: string;
  idempotencyKey: string;
  principal: Principal;
}

export interface ValidationOpts {
  /** If true (default), require a non-empty idempotency_key. */
  requireIdempotencyKey?: boolean;
  /** If true, allow empty tenant_id (platform-global RPCs like SyncBuyer). */
  allowEmptyTenantId?: boolean;
}

export function resolveContext(
  ctx: RequestContext | undefined,
  principal: Principal,
  opts: ValidationOpts = {},
): ResolvedContext {
  if (!ctx) throw new ValidationError("missing request context", "ctx");

  const requireIdem = opts.requireIdempotencyKey ?? true;
  if (!ctx.correlationId) {
    throw new ValidationError("missing correlation_id", "ctx.correlation_id");
  }
  if (requireIdem && !ctx.idempotencyKey) {
    throw new ValidationError("missing idempotency_key", "ctx.idempotency_key");
  }
  if (!opts.allowEmptyTenantId && !ctx.tenantId) {
    throw new ValidationError("missing tenant_id", "ctx.tenant_id");
  }
  if (!ctx.actorId) {
    throw new ValidationError("missing actor_id", "ctx.actor_id");
  }

  // actorId convention: "user:<uuid>" | "service:<name>" | "system:<job>"
  const [kind, value] = ctx.actorId.split(":", 2);
  if (!kind || !value) {
    throw new ValidationError(
      "actor_id must be '<kind>:<id>'",
      "ctx.actor_id",
    );
  }

  // Cross-check principal vs declared actor.
  if (principal.kind === "user") {
    if (kind !== "user") {
      throw new PermissionError("user principal cannot impersonate non-user actor");
    }
    if (value !== principal.user.sub) {
      throw new PermissionError("actor_id sub mismatch");
    }
  } else {
    // service principals are allowed to act as 'service' or 'system'.
    if (kind !== "service" && kind !== "system") {
      throw new PermissionError("service principal cannot act as user");
    }
  }

  return {
    tenantId: ctx.tenantId,
    actorUserId: kind === "user" ? value : null,
    correlationId: ctx.correlationId,
    idempotencyKey: ctx.idempotencyKey,
    principal,
  };
}
