// Outbound webhook delivery worker.
//
// Reads a webhook_deliveries row, signs the payload with the endpoint's
// secret, POSTs to the endpoint URL, and updates the row's status. Failure
// (non-2xx, network error, or simulated flake) throws so BullMQ schedules
// the next retry; the row is marked `dead` once the configured attempt
// ceiling is hit.
//
// 4xx responses are NOT retried — they indicate a permanent rejection
// (bad signature secret, malformed handler, missing route). 5xx and
// network errors are retried with exponential backoff.
import { Worker } from "bullmq";
import { eq } from "drizzle-orm";
import { withSystem } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { paymentIntents } from "@/db/schema/payment_intents";
import { signWebhook } from "@/lib/hmac";
import { log } from "@/lib/log";
import { getConnection } from "./queue";
import { decideOutcome, MAX_ATTEMPTS } from "./decide";
export { decideOutcome, MAX_ATTEMPTS };

export function startWebhookWorker(): Worker {
  const worker = new Worker<{ deliveryId: string }>(
    "webhook-delivery",
    async (job) => {
      const { deliveryId } = job.data;

      const ctx = await withSystem(async (tx) => {
        const rows = await tx
          .select()
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.id, deliveryId))
          .limit(1);
        const delivery = rows[0];
        if (!delivery) return null;
        if (delivery.status === "delivered" || delivery.status === "dead") {
          return null;
        }

        const epRows = await tx
          .select()
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.id, delivery.endpointId))
          .limit(1);
        const endpoint = epRows[0];
        if (!endpoint) {
          await tx
            .update(webhookDeliveries)
            .set({ status: "dead", deadAt: new Date() })
            .where(eq(webhookDeliveries.id, deliveryId));
          return null;
        }

        const attempt = delivery.attemptCount + 1;
        await tx
          .update(webhookDeliveries)
          .set({
            status: "delivering",
            attemptCount: attempt,
            lastAttemptAt: new Date(),
          })
          .where(eq(webhookDeliveries.id, deliveryId));

        // webhook_flake: force the first 2 attempts to fail regardless
        // of receiver response. The behaviour lives on the originating
        // intent.
        let forceFail = false;
        const intentPublicId =
          (delivery.payload as { data?: { object?: { id?: string } } })?.data
            ?.object?.id;
        if (intentPublicId && typeof intentPublicId === "string") {
          const ir = await tx
            .select({ behavior: paymentIntents.simulatedBehavior })
            .from(paymentIntents)
            .where(eq(paymentIntents.publicId, intentPublicId))
            .limit(1);
          if (ir[0]?.behavior === "webhook_flake" && attempt <= 2) {
            forceFail = true;
          }
        }

        return { delivery, endpoint, attempt, forceFail };
      });

      if (!ctx) return;
      const { endpoint, attempt, forceFail } = ctx;

      const rawBody = JSON.stringify(ctx.delivery.payload);
      const ts = Math.floor(Date.now() / 1000);
      const signature = signWebhook(endpoint.secret, ts, rawBody);

      let status = 0;
      let body = "";
      let networkError = false;
      try {
        const res = await fetch(endpoint.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-payments-signature": signature,
            "x-payments-timestamp": String(ts),
            "x-payments-event-id": ctx.delivery.publicId,
          },
          body: rawBody,
        });
        status = res.status;
        body = (await res.text()).slice(0, 2000);
      } catch (e) {
        status = 0;
        body = (e as Error).message.slice(0, 2000);
        networkError = true;
      }

      const decision = decideOutcome({ status, attempt, forceFail, networkError });

      if (decision === "delivered") {
        await withSystem(async (tx) => {
          await tx
            .update(webhookDeliveries)
            .set({
              status: "delivered",
              deliveredAt: new Date(),
              lastResponseStatus: status,
              lastResponseBody: body,
            })
            .where(eq(webhookDeliveries.id, deliveryId));
        });
        return;
      }

      const dead = decision === "dead" || decision === "no_retry";
      await withSystem(async (tx) => {
        await tx
          .update(webhookDeliveries)
          .set({
            status: dead ? "dead" : "failed",
            deadAt: dead ? new Date() : null,
            lastResponseStatus: status,
            lastResponseBody: forceFail ? "forced_flake" : body,
          })
          .where(eq(webhookDeliveries.id, deliveryId));
      });

      if (decision === "retry") {
        // Throw so BullMQ schedules the next attempt.
        throw new Error(
          forceFail ? "forced webhook flake" : `delivery failed: ${status}`,
        );
      }
    },
    { connection: getConnection() },
  );

  worker.on("failed", (job, err) => {
    log.warn({ jobId: job?.id, err: err.message }, "webhook delivery failed");
  });
  return worker;
}
