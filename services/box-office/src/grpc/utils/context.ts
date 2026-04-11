// RequestContext helpers — extract from incoming gRPC metadata, build
// for outgoing client calls. The wire shape is the protobuf message
// turnstyle.common.v1.RequestContext (see proto/common/common.proto).

import { randomUUID } from "node:crypto";

export interface RequestContext {
  tenant_id: string;
  actor_id: string;
  correlation_id: string;
  idempotency_key: string;
}

export function newCorrelationId(): string {
  return randomUUID();
}

export function buildOutboundCtx(opts: {
  tenantId: string;
  actorId: string;
  correlationId?: string;
  idempotencyKey: string;
}): RequestContext {
  return {
    tenant_id: opts.tenantId,
    actor_id: opts.actorId,
    correlation_id: opts.correlationId ?? newCorrelationId(),
    idempotency_key: opts.idempotencyKey,
  };
}

export function readInboundCtx(req: { ctx?: RequestContext }): RequestContext {
  const ctx = req.ctx;
  if (!ctx || !ctx.tenant_id) {
    return {
      tenant_id: "",
      actor_id: ctx?.actor_id ?? "system:unknown",
      correlation_id: ctx?.correlation_id ?? newCorrelationId(),
      idempotency_key: ctx?.idempotency_key ?? "",
    };
  }
  return ctx;
}
