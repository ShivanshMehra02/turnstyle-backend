// Extracts and validates the RequestContext attached to every mutating
// request. Mutations require ctx.idempotency_key; reads accept an empty key.
import { invalidArgument } from '@/lib/errors';
import type { RequestContext } from '@/middlewares/with-rls-context';

export function extractCtx(req: any, opts: { mutating?: boolean } = {}): RequestContext {
  const ctx = req?.ctx as Partial<RequestContext> | undefined;
  if (!ctx) throw invalidArgument('ctx required', 'ctx');
  if (opts.mutating && !ctx.idempotency_key) {
    throw invalidArgument('ctx.idempotency_key required for mutations', 'ctx.idempotency_key');
  }
  return {
    tenant_id: ctx.tenant_id ?? '',
    actor_id: ctx.actor_id ?? '',
    correlation_id: ctx.correlation_id ?? '',
    idempotency_key: ctx.idempotency_key ?? '',
  };
}
