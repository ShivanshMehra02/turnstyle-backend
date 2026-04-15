// Email worker. Reads an issued order's details, builds a structured
// ticket-confirmation email payload, logs it at info level (no real
// email provider in the assessment scope), and marks the order as
// emailed via the email_sent_at column.
//
// Guard read: orders that already have email_sent_at set are skipped
// so the worker is idempotent across retries and duplicate jobs.

import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { eq, sql } from "drizzle-orm";
import { QUEUE_NAMES } from "./queues";
import { withTenant } from "../db";
import { orderItems, buyers } from "../db/schema";
import { logger } from "../lib/logging/logger";

export interface EmailJobData {
  orderId: string;
  tenantId: string;
}

export function startEmailWorker(connection: IORedis): Worker {
  return new Worker(
    QUEUE_NAMES.EMAIL,
    async (job: Job<EmailJobData>) => {
      const { orderId, tenantId } = job.data;

      if (!tenantId) {
        logger.warn({ orderId }, "email worker: missing tenantId in job data, skipping");
        return;
      }

      await withTenant({ tenantId }, async (tx) => {
        // Guard read: lock the order row and check if email was already sent.
        const orderRows = (await tx.execute(sql`
          SELECT id, status, email_sent_at, buyer_id, event_id, total_cents, currency
            FROM orders
           WHERE id = ${orderId}
             FOR UPDATE
        `)) as unknown as Array<{
          id: string;
          status: string;
          email_sent_at: Date | null;
          buyer_id: string;
          event_id: string;
          total_cents: number;
          currency: string;
        }>;
        const order = orderRows[0];

        if (!order) {
          logger.warn({ orderId }, "email worker: order not found, skipping");
          return;
        }

        if (order.email_sent_at) {
          logger.info({ orderId }, "email worker: already emailed, skipping");
          return;
        }

        if (order.status !== "issued") {
          logger.info(
            { orderId, status: order.status },
            "email worker: order not in issued state, skipping",
          );
          return;
        }

        // Read buyer email
        const buyerRows = await tx
          .select({ email: buyers.email, displayName: buyers.displayName })
          .from(buyers)
          .where(eq(buyers.id, order.buyer_id))
          .limit(1);
        const buyer = buyerRows[0];

        if (!buyer) {
          logger.warn({ orderId, buyerId: order.buyer_id }, "email worker: buyer not found");
          return;
        }

        // Read order items (ticket lines)
        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId));

        // Read event name
        const eventRows = (await tx.execute(sql`
          SELECT name FROM events WHERE id = ${order.event_id}
        `)) as unknown as Array<{ name: string }>;
        const eventName = eventRows[0]?.name ?? "Unknown Event";

        // Build structured email payload
        const emailPayload = {
          to: buyer.email,
          subject: `Your tickets for ${eventName}`,
          body: {
            greeting: `Hi ${buyer.displayName ?? buyer.email},`,
            message: "Your order has been confirmed and tickets are ready!",
            orderSummary: {
              orderId: order.id,
              event: eventName,
              totalCents: order.total_cents,
              currency: order.currency,
              items: items.map((item) => ({
                tierId: item.tierId,
                quantity: item.quantity,
                lineTotalCents: item.lineTotalCents,
                seatIds: item.seatIds,
              })),
            },
          },
        };

        logger.info({ orderId, emailPayload }, "email worker: sending ticket confirmation email");

        // Mark as sent
        await tx.execute(sql`
          UPDATE orders
             SET email_sent_at = now(),
                 updated_at = now()
           WHERE id = ${orderId}
        `);

        logger.info({ orderId }, "email worker: marked email_sent_at");
      });
    },
    { connection, concurrency: 2 },
  );
}
