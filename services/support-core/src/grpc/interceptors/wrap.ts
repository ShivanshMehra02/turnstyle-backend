// Compose auth + request-context + error-mapping into a single handler
// wrapper. Every RPC registered on the gRPC server goes through wrap().
//
// Usage:
//   server.addService(SupportServiceDef, {
//     fileTicket: wrap(fileTicketHandler, { allowEmptyTenantId: false }),
//     ...
//   });
//
// The wrapped handler signature follows @grpc/grpc-js's
// `handleUnaryCall<Req, Res>` shape so it plugs into addService() with no
// adapter.
import type {
  ServerUnaryCall,
  sendUnaryData,
} from "@grpc/grpc-js";
import { authenticate } from "./auth";
import {
  resolveContext,
  type ResolvedContext,
  type ValidationOpts,
} from "./request-context";
import { toServiceError } from "./error-mapping";
import { logger } from "../../lib/logging/logger";

interface ReqWithCtx {
  ctx?: import("../types").RequestContext;
}

export type WrappedHandler<Req, Res> = (
  req: Req,
  ctx: ResolvedContext,
) => Promise<Res>;

export function wrap<Req extends ReqWithCtx, Res>(
  handler: WrappedHandler<Req, Res>,
  opts: ValidationOpts = {},
) {
  return async function (
    call: ServerUnaryCall<Req, Res>,
    callback: sendUnaryData<Res>,
  ): Promise<void> {
    const correlationId = call.request?.ctx?.correlationId ?? "unknown";
    try {
      const principal = await authenticate(call.metadata);
      const ctx = resolveContext(call.request?.ctx, principal, opts);
      const res = await handler(call.request, ctx);
      callback(null, res);
    } catch (err) {
      const svcErr = toServiceError(err, correlationId);
      logger.warn(
        { code: svcErr.code, msg: svcErr.message, correlation_id: correlationId },
        "rpc error",
      );
      callback(svcErr, null);
    }
  };
}
