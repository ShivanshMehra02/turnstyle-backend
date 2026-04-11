// Delayed pending-intent resolver.
//
// Used by `pending_then_resolve` (and any future delayed-success flow).
// On run: transition the intent to its terminal status, insert the charge
// row if succeeded, and enqueue the corresponding webhook delivery.
import { Worker } from "bullmq";
import { eq } from "drizzle-orm";
import { withSystem } from "@/db";
import { paymentIntents, charges } from "@/db/schema/payment_intents";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { newChargeId, newWebhookEventId } from "@/lib/ids";
import { log } from "@/lib/log";
import { getConnection, enqueueWebhook } from "./queue";

export function startPendingResolveWorker(): Worker {
  const worker = new Worker<{
    intentId: string;
    terminalStatus: "succeeded" | "failed";
  }>(
    "pending-resolve",
    async (job) => {
      const { intentId, terminalStatus } = job.data;

      const deliveryIds = await withSystem(async (tx) => {
        const rows = await tx
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.id, intentId))
          .limit(1);
        const intent = rows[0];
        if (!intent || intent.status !== "processing") return [] as string[];

        if (terminalStatus === "succeeded") {
          await tx.insert(charges).values({
            publicId: newChargeId(),
            paymentIntentId: intent.id,
            accountId: intent.accountId,
            status: "succeeded",
            amountCents: intent.amountCents,
            currency: intent.currency,
          });
        }

        await tx
          .update(paymentIntents)
          .set({
            status: terminalStatus,
            updatedAt: new Date(),
            lastError:
              terminalStatus === "failed" ? "pending resolution failed" : null,
          })
          .where(eq(paymentIntents.id, intent.id));

        const endpoints = await tx
          .select()
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.accountId, intent.accountId));
        const eventType =
          terminalStatus === "succeeded"
            ? "payment_intent.succeeded"
            : "payment_intent.payment_failed";
        const ids: string[] = [];
        for (const ep of endpoints) {
          const events = ep.enabledEvents as string[];
          if (!events.includes(eventType)) continue;
          const inserted = await tx
            .insert(webhookDeliveries)
            .values({
              publicId: newWebhookEventId(),
              endpointId: ep.id,
              accountId: intent.accountId,
              eventType,
              payload: {
                id: newWebhookEventId(),
                type: eventType,
                created: Math.floor(Date.now() / 1000),
                data: {
                  object: {
                    id: intent.publicId,
                    object: "payment_intent",
                    status: terminalStatus,
                    amount: intent.amountCents,
                    currency: intent.currency,
                    metadata: intent.metadata,
                  },
                },
              },
            })
            .returning({ id: webhookDeliveries.id });
          if (inserted[0]) ids.push(inserted[0].id);
        }
        return ids;
      });

      for (const id of deliveryIds) await enqueueWebhook(id);
      log.info({ intentId, terminalStatus }, "pending intent resolved");
    },
    { connection: getConnection() },
  );
  return worker;
}
