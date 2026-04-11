// Shapes an HTTP request into the RequestContext that domain services
// consume. Mutations require an `Idempotency-Key` header — identity-core
// uses the same key on replay to avoid double-writing downstream sync
// jobs. Reads default to an empty key.
//
// actor_id: auth.sub if present, else empty. For bootstrap POSTs that
// arrive with no bearer (dev-only), actor_id is the literal 'bootstrap'.
// correlation_id: `x-correlation-id` header if supplied, else a fresh
// uuid so logs can be tied end-to-end even for ad-hoc calls.

import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { RequestContext } from '@/db/session';
import { invalidArgument } from '@/lib/errors';

export function buildCtx(
  req: Request,
  opts: { tenantId?: string; mutating?: boolean } = {},
): RequestContext {
  const idempotencyKey =
    req.header('idempotency-key') || req.header('x-idempotency-key') || '';
  if (opts.mutating && !idempotencyKey) {
    throw invalidArgument(
      'Idempotency-Key header required for mutations',
      'Idempotency-Key',
    );
  }
  return {
    tenant_id: opts.tenantId ?? '',
    actor_id: req.auth?.sub ?? (req.auth?.isDevAdmin ? 'dev-admin' : 'bootstrap'),
    correlation_id: req.header('x-correlation-id') || randomUUID(),
    idempotency_key: idempotencyKey,
  };
}
