// HTTP idempotency keys are caller-supplied, opaque strings scoped by
// (tenant_id, scope). The platform's gRPC idempotency keys follow the
// canonical {op}:{entity_id}:{attempt_n} format (see IDEMPOTENCY.md).
// HTTP and gRPC use different tables and different semantics:
//   - HTTP: request-hash comparison, 409 on body mismatch
//   - gRPC: orchestrator-managed attempt counter, replay returns stored response
//
// Hono middleware that wraps a mutating handler in an idempotency
// transaction. The handler must return a JSON-serializable result; this
// middleware persists the (status, body) so that a replay (same tenant,
// same scope, same key, same body) returns the cached response verbatim.
//
// Required header: `Idempotency-Key`. If `required` is true (default for
// POST /orders), missing key returns 400. Otherwise the middleware is a
// no-op pass-through.

import type { Context, Next } from "hono";
import { withTenant } from "../../db";
import {
  hashRequest,
  lookupOrInsert,
  recordResponse,
} from "../../lib/idempotency/store";

export interface IdempotencyOptions {
  scope: string;
  required?: boolean;
  // Optional tenant resolver. Default reads c.var.tenantId (set by
  // staff JWT middleware). Buyer routes do NOT have tenant on the JWT
  // — they supply a resolver that parses the raw body and looks up
  // the tenant via the owner pool (e.g. from event_id). Returning
  // null means "can't resolve" and the middleware responds 400.
  tenantResolver?: (c: Context, rawBody: string) => Promise<string | null>;
}

export function idempotency(opts: IdempotencyOptions) {
  return async (c: Context, next: Next) => {
    const key = c.req.header("idempotency-key");
    if (!key) {
      if (opts.required) {
        return c.json({ error: "missing Idempotency-Key header" }, 400);
      }
      return next();
    }

    // Snapshot the body so we can hash + replay it. Hono parses on demand,
    // so we read raw text once and stash it back.
    const rawBody = await c.req.text();
    const requestHash = hashRequest(rawBody);

    let tenantId: string | null;
    if (opts.tenantResolver) {
      tenantId = await opts.tenantResolver(c, rawBody);
      if (tenantId) c.set("tenantId" as never, tenantId as never);
    } else {
      tenantId = (c.get("tenantId" as never) as string) || null;
    }
    if (!tenantId) {
      return c.json({ error: "tenant context missing" }, 401);
    }

    try {
      return await withTenant({ tenantId }, async (tx) => {
        const probe = await lookupOrInsert(tx, {
          tenantId,
          scope: opts.scope,
          key,
          requestHash,
        });

        if (probe.status === "conflict") {
          return c.json(
            { error: "Idempotency-Key reused with different request body" },
            409,
          );
        }
        if (probe.status === "replay") {
          return c.json(
            probe.responseBody as object,
            probe.responseStatus as 200,
          );
        }

        // Fresh: stash the locked tx + body on the context, run the handler,
        // capture its response, and persist it before committing.
        c.set("idempotencyTx" as never, tx);
        c.set("idempotencyRawBody" as never, rawBody);
        await next();

        // Hono response → status + JSON body. The downstream handler is
        // expected to use c.json(...) so res.headers includes content-type.
        const res = c.res.clone();
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        await recordResponse(tx, {
          tenantId,
          scope: opts.scope,
          key,
          requestHash,
          responseStatus: res.status,
          responseBody: body,
        });
      });
    } catch (err) {
      return c.json(
        { error: "internal error", detail: (err as Error).message },
        500,
      );
    }
  };
}
