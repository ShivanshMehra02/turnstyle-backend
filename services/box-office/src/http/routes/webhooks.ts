// Payment-gateway webhook receiver. Verifies HMAC on the raw body,
// inserts an inbox row (idempotent on delivery_id), enqueues the
// applyPaymentWebhook job, and returns 200 immediately.
//
// Two important properties:
//   1. The receiver runs WITHOUT a tenant context. The webhook arrives
//      before we know which tenant the intent belongs to. The inbox
//      table's RLS policies grant nucleus_services full access without
//      a tenant scope precisely for this reason.
//   2. We do the minimum amount of work synchronously. The actual saga
//      transitions happen in the worker — that way a slow fulfillment-
//      core call doesn't make the gateway think the webhook timed out.
//
// Signature scheme:
//   We accept the timestamped form preferentially: header
//   `x-payment-timestamp` plus `x-payment-signature` over
//   `${timestamp}.${raw_body}`. This is what the post-bootstrap
//   payment-gateway mock signs. If `x-payment-timestamp` is missing we
//   fall back to the legacy un-timestamped form so pass-2 tests don't
//   need to flip every header.

import { Hono } from "hono";
import env from "@env";
import type { Queue } from "bullmq";
import { withSystem } from "../../db";
import { insertInboxIdempotent } from "../../db/queries/webhookInbox";
import { verifySignature, verifyTimestampedSignature } from "../../lib/utils/hmac";
import { logger } from "../../lib/logging/logger";

export function webhookRoutes(opts: { paymentWebhookQueue: Queue }) {
  const r = new Hono();

  // Shared handler so /webhooks/payment (legacy) and
  // /webhooks/payment-gateway (e2e contract) both route through the
  // same logic.
  const handle = async (c: any) => {
    const rawSig = c.req.header("x-payments-signature") ?? c.req.header("x-payment-signature") ?? "";
    const tsHeader = c.req.header("x-payments-timestamp") ?? c.req.header("x-payment-timestamp");
    const deliveryId = c.req.header("x-payments-event-id") ?? c.req.header("x-delivery-id");
    if (!deliveryId) return c.json({ error: "missing x-delivery-id" }, 400);

    const raw = await c.req.text();

    // Parse Stripe-style signature header: "t=<unix>,v1=<hex>"
    let sig = rawSig;
    let ts: number | undefined;
    if (rawSig.startsWith("t=")) {
      const parts = Object.fromEntries(
        rawSig.split(",").map((kv: string) => {
          const i = kv.indexOf("=");
          return [kv.slice(0, i), kv.slice(i + 1)];
        }),
      );
      sig = parts.v1 ?? "";
      ts = Number(parts.t);
    } else if (tsHeader != null) {
      ts = Number(tsHeader);
    }

    if (ts != null && Number.isFinite(ts)) {
      const result = verifyTimestampedSignature({
        rawBody: raw,
        signature: sig,
        timestamp: ts,
        secret: env.PAYMENT_GATEWAY_WEBHOOK_SECRET,
      });
      if (!result.ok) {
        return c.json({ error: `invalid signature: ${result.reason}` }, 401);
      }
    } else if (!verifySignature(raw, sig, env.PAYMENT_GATEWAY_WEBHOOK_SECRET)) {
      return c.json({ error: "invalid signature" }, 401);
    }

    let payload: any;
    try {
      payload = JSON.parse(raw);
    } catch {
      return c.json({ error: "invalid json" }, 400);
    }

    // Optional provider sequence number for the version-guarded inbox.
    // Falls back to NULL (no monotonic ordering enforced) when missing.
    const providerSeq =
      typeof payload?.provider_seq === "number"
        ? payload.provider_seq
        : typeof payload?.data?.provider_seq === "number"
          ? payload.data.provider_seq
          : null;

    const inboxRow = await withSystem((tx) =>
      insertInboxIdempotent(tx, {
        deliveryId,
        paymentIntentId: payload?.data?.object?.id ?? payload?.data?.id ?? payload?.payment_intent_id ?? null,
        eventType: payload?.type ?? "unknown",
        payload,
        signature: sig,
        providerSeq,
      }),
    );

    if (!inboxRow.processed_at) {
      // Only enqueue if we haven't already processed it. ON CONFLICT in
      // the inbox is the source of truth for dedup.
      await opts.paymentWebhookQueue.add(
        "process",
        { inboxId: inboxRow.id },
        { jobId: inboxRow.id, attempts: 5, backoff: { type: "exponential", delay: 1000 } },
      );
    }

    logger.info({ deliveryId, inboxId: inboxRow.id }, "webhook accepted");
    return c.json({ accepted: true });
  };

  r.post("/webhooks/payment", handle);
  r.post("/webhooks/payment-gateway", handle);

  return r;
}
