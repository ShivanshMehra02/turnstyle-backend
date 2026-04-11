// Build a ResolvedContext for direct handler invocation in tests, bypassing
// the wrap() composer (which would require a real gRPC call). Mirrors what
// the auth + request-context interceptors would produce.
import { randomUUID } from "node:crypto";
import type { ResolvedContext } from "../../src/grpc/interceptors/request-context";

export function userCtx(opts: {
  tenantId: string;
  userId: string;
  idempotencyKey?: string;
}): ResolvedContext {
  return {
    tenantId: opts.tenantId,
    actorUserId: opts.userId,
    correlationId: randomUUID(),
    idempotencyKey: opts.idempotencyKey ?? `test:${randomUUID()}`,
    principal: {
      kind: "user",
      user: { sub: opts.userId, email: undefined, groups: [] },
    },
  };
}

export function serviceCtx(opts: {
  tenantId: string;
  service: string;
  idempotencyKey?: string;
}): ResolvedContext {
  return {
    tenantId: opts.tenantId,
    actorUserId: null,
    correlationId: randomUUID(),
    idempotencyKey: opts.idempotencyKey ?? `test:${randomUUID()}`,
    principal: { kind: "service", service: opts.service },
  };
}
