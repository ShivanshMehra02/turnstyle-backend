// Idempotency store. One row per (tenant_id, scope, key) — see
// src/db/schema/idempotencyKeys.ts.
//
// USAGE PATTERN (HTTP handler):
//
//   await withTenant({ tenantId }, async (tx) => {
//     const probe = await lookupOrInsert(tx, { tenantId, scope, key, requestHash });
//     if (probe.status === 'replay')   return replay(probe);   // cached response
//     if (probe.status === 'conflict') return conflict();      // same key, diff body
//     // probe.status === 'fresh' — do the work, then:
//     await recordResponse(tx, { tenantId, scope, key, status, body });
//   });
//
// INVARIANTS
//   - lookup + insert + the handler's mutation MUST run in the SAME tx so a
//     crash mid-handler rolls everything back. The placeholder row inserted
//     by lookupOrInsert() is the lock that serializes concurrent retries.
//   - The lookup uses SELECT FOR UPDATE so a concurrent retry blocks until
//     the first attempt either commits (then sees `replay`) or rolls back
//     (then sees `fresh` again on its own re-read).
//   - We hash the request body so two clients accidentally reusing the same
//     key on different bodies see a conflict instead of stale-cached output.

import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { Tx } from "../../db";

export interface IdempotencyKeyArgs {
  tenantId: string;
  scope: string;
  key: string;
  requestHash: string;
}

export type IdempotencyProbe =
  | { status: "fresh" }
  | { status: "replay"; responseStatus: number; responseBody: unknown }
  | { status: "conflict" };

export function hashRequest(body: unknown): string {
  return createHash("sha256")
    .update(typeof body === "string" ? body : JSON.stringify(body ?? null))
    .digest("hex");
}

export async function lookupOrInsert(
  tx: Tx,
  args: IdempotencyKeyArgs,
): Promise<IdempotencyProbe> {
  // Try to claim the slot. If it's already taken, the conflict branch
  // returns the existing row (locked FOR UPDATE so we wait for an
  // in-flight peer to finish writing its response).
  const inserted = (await tx.execute(sql`
    INSERT INTO idempotency_keys (tenant_id, scope, key, request_hash)
    VALUES (${args.tenantId}, ${args.scope}, ${args.key}, ${args.requestHash})
    ON CONFLICT (tenant_id, scope, key) DO NOTHING
    RETURNING tenant_id
  `)) as unknown as Array<{ tenant_id: string }>;

  if (inserted.length > 0) {
    return { status: "fresh" };
  }

  const existing = (await tx.execute(sql`
    SELECT request_hash, response_status, response_body
      FROM idempotency_keys
     WHERE tenant_id = ${args.tenantId}
       AND scope     = ${args.scope}
       AND key       = ${args.key}
     FOR UPDATE
  `)) as unknown as Array<{
    request_hash: string;
    response_status: number | null;
    response_body: unknown;
  }>;

  const row = existing[0];
  if (!row) {
    // Race lost a Houdini — the row was deleted between INSERT and SELECT.
    // Treat as fresh; the next caller will retry the insert.
    return { status: "fresh" };
  }
  if (row.request_hash !== args.requestHash) {
    return { status: "conflict" };
  }
  if (row.response_status == null) {
    // Peer is still in-flight (we're holding the FOR UPDATE lock now;
    // they'll have committed before we got here, so a missing status
    // means the peer crashed before recording its response). Treat as
    // fresh — we'll re-run and overwrite via recordResponse.
    return { status: "fresh" };
  }
  return {
    status: "replay",
    responseStatus: row.response_status,
    responseBody: row.response_body,
  };
}

export async function recordResponse(
  tx: Tx,
  args: IdempotencyKeyArgs & { responseStatus: number; responseBody: unknown },
): Promise<void> {
  await tx.execute(sql`
    UPDATE idempotency_keys
       SET response_status = ${args.responseStatus},
           response_body   = ${JSON.stringify(args.responseBody ?? null)}::jsonb
     WHERE tenant_id = ${args.tenantId}
       AND scope     = ${args.scope}
       AND key       = ${args.key}
  `);
}
