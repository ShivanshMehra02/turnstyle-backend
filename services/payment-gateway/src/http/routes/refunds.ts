// Refund creation. Server-to-server. Honours Idempotency-Key.
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { withSystem } from "@/db";
import { charges, refunds } from "@/db/schema/payment_intents";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { newRefundId, newWebhookEventId } from "@/lib/ids";
import { enqueueWebhook } from "@/workers/queue";
import { requireSecretKey, getAccount } from "../middleware/auth";

export const createRefundBody = z.object({
  charge: z.string(),
  amount_cents: z.number().int().positive().optional(),
  reason: z.string().optional(),
});

export const refundRoutes = new Hono();
refundRoutes.use("*", requireSecretKey);

function serializeRefund(row: typeof refunds.$inferSelect) {
  return {
    id: row.publicId,
    object: "refund",
    status: row.status,
    amount: row.amountCents,
    currency: row.currency,
    reason: row.reason,
    created: Math.floor(row.createdAt.getTime() / 1000),
  };
}

refundRoutes.post("/", async (c) => {
  const account = getAccount(c);
  const input = createRefundBody.parse(await c.req.json());
  const idempotencyKey = c.req.header("idempotency-key") ?? null;

  const { row, charge, deliveryIds, replayed } = await withSystem(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx
        .select()
        .from(refunds)
        .where(
          and(
            eq(refunds.accountId, account.id),
            eq(refunds.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (existing[0]) {
        return {
          row: existing[0],
          charge: null,
          deliveryIds: [] as string[],
          replayed: true,
        };
      }
    }

    const chargeRows = await tx
      .select()
      .from(charges)
      .where(
        and(eq(charges.publicId, input.charge), eq(charges.accountId, account.id)),
      )
      .limit(1);
    const ch = chargeRows[0];
    if (!ch) throw new HTTPException(404, { message: "charge not found" });
    if (ch.status !== "succeeded") {
      throw new HTTPException(400, { message: "charge not refundable" });
    }
    const refundAmount = input.amount_cents ?? ch.amountCents;
    const remaining = ch.amountCents - ch.amountRefundedCents;
    if (refundAmount > remaining) {
      throw new HTTPException(400, { message: "refund exceeds remaining" });
    }

    const inserted = await tx
      .insert(refunds)
      .values({
        publicId: newRefundId(),
        chargeId: ch.id,
        accountId: account.id,
        idempotencyKey,
        status: "succeeded",
        amountCents: refundAmount,
        currency: ch.currency,
        reason: input.reason ?? null,
      })
      .returning();

    await tx
      .update(charges)
      .set({ amountRefundedCents: ch.amountRefundedCents + refundAmount })
      .where(eq(charges.id, ch.id));

    const endpoints = await tx
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.accountId, account.id));
    const ids: string[] = [];
    for (const ep of endpoints) {
      const events = ep.enabledEvents as string[];
      if (!events.includes("charge.refunded")) continue;
      const dRow = await tx
        .insert(webhookDeliveries)
        .values({
          publicId: newWebhookEventId(),
          endpointId: ep.id,
          accountId: account.id,
          eventType: "charge.refunded",
          payload: {
            id: newWebhookEventId(),
            type: "charge.refunded",
            created: Math.floor(Date.now() / 1000),
            data: {
              object: {
                id: ch.publicId,
                object: "charge",
                amount: ch.amountCents,
                amount_refunded: ch.amountRefundedCents + refundAmount,
                currency: ch.currency,
                refund: inserted[0]!.publicId,
              },
            },
          },
        })
        .returning({ id: webhookDeliveries.id });
      if (dRow[0]) ids.push(dRow[0].id);
    }

    return { row: inserted[0]!, charge: ch, deliveryIds: ids, replayed: false };
  });

  if (!replayed) {
    for (const id of deliveryIds) await enqueueWebhook(id);
  }

  return c.json(serializeRefund(row), replayed ? 200 : 201);
});
