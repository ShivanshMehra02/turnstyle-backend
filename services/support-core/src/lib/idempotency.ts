// Idempotency middleware. Backed by the idempotency_keys table created in
// 002-support-core-schema-core/002_support_infra.sql. Spec is in
// docs/prompts/00-shared-preamble.md §3:
//
//   Every mutating gRPC method takes an idempotency key of the form
//   {op}:{order_id}:{attempt_n} and returns a was_already_* boolean.
//   Handlers MUST read the idempotency_keys table inside the same
//   transaction as the write. Replay returns the stored response verbatim.
//
// "Verbatim" is load-bearing: we serialize the original response to JSONB
// and re-hydrate it on replay. We do NOT recompute the response from the
// (possibly mutated) DB state — that defeats the purpose of replay.
//
// FileTicket is special-cased per the support-core spec: its dedupe key is
// `correlation_id` (not the generic op:entity:attempt form), because the
// upstream caller — identity-core — knows correlation_id at the moment it
// decides to file a ticket but doesn't have an order_id. Same table, same
// machinery; just a different key string.
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Tx } from "../db";

/**
 * Compute a stable SHA-256 hex digest of a request body for idempotency
 * request-hash comparison. Accepts any JSON-serializable value.
 */
export function computeRequestHash(body: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex");
}

/**
 * Shape of a parsed idempotency key. The generic form is
 * `{op}:{entity_id}:{attempt_n}` per the shared preamble. FileTicket is
 * special-cased to `file_ticket:{tenant_id}:{correlation_id_or_uuid}` —
 * see the comment block above. The parser tolerates both shapes:
 *   - generic: 3 colon-separated segments where the last segment is a
 *     positive integer attempt number.
 *   - file_ticket special: any 3 segments starting with `file_ticket`
 *     (the third segment is treated as a correlation id, not an attempt).
 */
export interface ParsedIdempotencyKey {
  op: string;
  entityId: string;
  /** Numeric attempt counter for the generic form; null for file_ticket. */
  attempt: number | null;
}

export function parseIdempotencyKey(key: string): ParsedIdempotencyKey {
  if (typeof key !== "string" || key.length === 0) {
    throw new Error("idempotency key must be a non-empty string");
  }
  const parts = key.split(":");
  if (parts.length !== 3) {
    throw new Error(
      `idempotency key must be op:entity_id:attempt (got ${parts.length} segments)`,
    );
  }
  const [op, entityId, third] = parts as [string, string, string];
  if (!op || !entityId || !third) {
    throw new Error("idempotency key segments must all be non-empty");
  }
  if (op === "file_ticket") {
    // FileTicket form — third segment is the correlation id, not an attempt.
    return { op, entityId, attempt: null };
  }
  // Generic form: third segment must parse as a positive integer.
  if (!/^\d+$/.test(third)) {
    throw new Error(
      `idempotency key attempt segment must be a positive integer (got "${third}")`,
    );
  }
  const attempt = Number(third);
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error(
      `idempotency key attempt must be >= 1 (got ${attempt})`,
    );
  }
  return { op, entityId, attempt };
}

export interface IdempotencyHit<T> {
  response: T;
  wasAlready: true;
}
export interface IdempotencyMiss<T> {
  response: T;
  wasAlready: false;
}
export type IdempotencyResult<T> = IdempotencyHit<T> | IdempotencyMiss<T>;

/**
 * Look up `key`; if hit, return the stored response verbatim. Otherwise run
 * `fn`, store its result keyed by (key, op), and return it.
 *
 * The lookup, the work, and the insert all happen inside `tx` — the caller
 * supplies the transaction handle from withRequestContext. If the work
 * throws, the insert never happens and the next attempt runs `fn` again.
 */
export async function withIdempotency<T>(
  tx: Tx,
  key: string,
  op: string,
  requestHash: string,
  fn: () => Promise<T>,
): Promise<IdempotencyResult<T>> {
  const existing = (await tx.execute(
    sql`SELECT response_json, request_hash FROM idempotency_keys WHERE key = ${key} AND op = ${op} LIMIT 1`,
  )) as unknown as Array<{ response_json: unknown; request_hash: string | null }>;
  if (existing[0]) {
    if (existing[0].request_hash && existing[0].request_hash !== requestHash) {
      throw new Error(`idempotency key ${key} reused with different request body`);
    }
    return { response: existing[0].response_json as T, wasAlready: true };
  }

  const response = await fn();

  // INSERT is also inside `tx`; if any later step in the same tx fails, the
  // key insert rolls back too. That's the right semantics: a partial commit
  // would let a later replay return a phantom response for work that never
  // landed.
  await tx.execute(
    sql`INSERT INTO idempotency_keys (key, op, request_hash, response_json)
        VALUES (${key}, ${op}, ${requestHash}, ${JSON.stringify(response)}::jsonb)
        ON CONFLICT (key) DO NOTHING`,
  );

  return { response, wasAlready: false };
}
