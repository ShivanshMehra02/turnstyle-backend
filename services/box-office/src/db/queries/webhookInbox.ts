// payment_webhook_inbox is the only table in this service that lives
// outside the tenant scope — the webhook receiver writes to it BEFORE
// resolving which tenant the intent belongs to. Use `withSystem` (no
// tenant GUC) when calling these.

import { sql } from "drizzle-orm";
import type { Tx } from "../index";
import { paymentWebhookInbox } from "../schema/orders";

export interface InsertInboxInput {
  deliveryId: string;
  paymentIntentId: string | null;
  eventType: string;
  payload: unknown;
  signature: string;
  providerSeq?: number | null;
}

// Returns the inserted row, or the existing one if delivery_id was a
// dup. The inbox uniqueness on delivery_id IS the dedup mechanism.
export async function insertInboxIdempotent(tx: Tx, input: InsertInboxInput) {
  const providerSeq = input.providerSeq ?? null;
  const rows = (await tx.execute(sql`
    INSERT INTO payment_webhook_inbox
      (delivery_id, payment_intent_id, event_type, payload, signature, provider_seq)
    VALUES
      (${input.deliveryId}, ${input.paymentIntentId},
       ${input.eventType}, ${JSON.stringify(input.payload)}::jsonb,
       ${input.signature}, ${providerSeq})
    ON CONFLICT (delivery_id) DO UPDATE SET delivery_id = EXCLUDED.delivery_id
    RETURNING id, processed_at
  `)) as unknown as Array<{ id: string; processed_at: Date | null }>;
  return rows[0]!;
}

export async function markInboxProcessed(
  tx: Tx,
  id: string,
  error: string | null,
) {
  await tx.execute(sql`
    UPDATE payment_webhook_inbox
       SET processed_at = now(),
           processing_error = ${error}
     WHERE id = ${id}
  `);
}

// Re-export for convenience
export { paymentWebhookInbox };
