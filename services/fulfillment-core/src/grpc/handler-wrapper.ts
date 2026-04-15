// Per-handler wrapper that consolidates the four interceptor concerns:
//
//   1. JWT validation       (optional — toggled by `requireJwt`)
//   2. Request-context      — extract ctx { tenant_id, actor_id, ... }
//   3. Idempotency          — for mutating RPCs, lookup-then-store
//   4. Error mapping        — translate thrown AppError to gRPC status
//
// We do this as a wrapper rather than a true gRPC ServerInterceptor
// because @grpc/grpc-js does not yet ship a stable server-side
// interceptor API; wrapping handlers is the established pattern.

import { createHash } from "node:crypto";
import * as grpc from "@grpc/grpc-js";
import { Transaction } from "sequelize";
import { withRequestContext } from "../db";
import * as idempotency from "../db/queries/idempotency-keys";
import { verifyJwt } from "./auth/jwt";
import { toGrpcError } from "./errors";

export interface CtxFromRequest {
  tenant_id: string;
  actor_id?: string;
  correlation_id?: string;
  idempotency_key?: string;
}

export interface HandlerOptions {
  operation: string;
  mutating: boolean;
  requireJwt?: boolean;
  allowEmptyTenantId?: boolean;
}

export type Handler<Req, Res> = (
  req: Req,
  tx: Transaction,
  meta: { tenantId: string; actorId?: string }
) => Promise<Res>;

function extractCtx(req: unknown): CtxFromRequest | undefined {
  return (req as { ctx?: CtxFromRequest } | undefined)?.ctx;
}

function markReplay<Res>(res: Res): Res {
  // The proto convention is `was_already_*` booleans on each response.
  // We flip the first one we find.
  const obj = res as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (k.startsWith("was_already_") && typeof obj[k] === "boolean") {
      obj[k] = true;
      return res;
    }
  }
  return res;
}

export function wrap<Req, Res>(
  opts: HandlerOptions,
  handler: Handler<Req, Res>
): grpc.handleUnaryCall<Req, Res> {
  return async (call, callback) => {
    try {
      if (opts.requireJwt) {
        const auth = call.metadata.get("authorization")[0];
        if (typeof auth !== "string" || !auth.startsWith("Bearer ")) {
          throw Object.assign(new Error("missing bearer"), {
            code: "UNAUTHENTICATED",
          });
        }
        // JWT verification proves the caller has a valid token. Authorization
        // context (tenant_id, actor_id) comes from RequestContext in the proto.
        // We don't extract claims from the JWT for gRPC handlers — that's the
        // HTTP middleware pattern (see box-office's jwt.ts).
        await verifyJwt(auth.slice("Bearer ".length));
      }

      const ctx = extractCtx(call.request);
      if (!opts.allowEmptyTenantId && !ctx?.tenant_id) {
        throw Object.assign(new Error("ctx.tenant_id required"), {
          code: "INVALID_ARGUMENT",
        });
      }

      const requestHash = createHash("sha256")
        .update(JSON.stringify(call.request))
        .digest("hex");

      const result = await withRequestContext(
        { tenantId: ctx?.tenant_id ?? "", userId: ctx?.actor_id },
        async (tx) => {
          if (opts.mutating && ctx?.idempotency_key && ctx.tenant_id) {
            const hit = await idempotency.lookup(
              ctx.tenant_id,
              ctx.idempotency_key,
              requestHash,
              tx
            );
            if (hit) {
              return markReplay(hit.response as Res);
            }
          }

          const res = await handler(call.request, tx, {
            tenantId: ctx?.tenant_id ?? "",
            actorId: ctx?.actor_id,
          });

          if (opts.mutating && ctx?.idempotency_key && ctx.tenant_id) {
            await idempotency.store(
              ctx.tenant_id,
              ctx.idempotency_key,
              opts.operation,
              requestHash,
              res as unknown as object,
              tx
            );
          }
          return res;
        }
      );

      callback(null, result);
    } catch (err) {
      callback(toGrpcError(err), null as unknown as Res);
    }
  };
}
