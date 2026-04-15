// Server-to-server payment intent endpoints. Stripe Checkout shape.
//
// POST /v1/payment_intents          — create + return hosted URL.
// GET  /v1/payment_intents/:id      — retrieve (caller polling for the
//                                     pending_then_resolve flow).
// POST /v1/payment_intents/:id/confirm
//                                   — manual confirm. Test affordance:
//                                     advances `requires_payment_method`
//                                     to `processing` and immediately
//                                     resolves per the row's behaviour.
//                                     Real Stripe uses /confirm for
//                                     non-Checkout flows; we expose it
//                                     so scenario tests don't have to
//                                     drive a real browser.
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import env from "@env";
import { withSystem } from "@/db";
import { paymentIntents, charges } from "@/db/schema/payment_intents";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import {
  newChargeId,
  newClientSecret,
  newPaymentIntentId,
  newWebhookEventId,
} from "@/lib/ids";
import { isBehaviour, planBehaviour, type Behaviour } from "@/lib/behaviours";
import { parseIdempotencyKey } from "@/lib/idempotency";
import { enqueuePendingResolve, enqueueWebhook } from "@/workers/queue";
import { requireSecretKey, getAccount } from "../middleware/auth";

export const createBody = z.object({
  amount_cents: z.number().int().positive(),
  currency: z.string().length(3),
  return_url: z.string().url(),
  metadata: z.record(z.unknown()).optional(),
});

function allowedReturnHost(url: string): boolean {
  try {
    const u = new URL(url);
    const allowed = env.ALLOWED_RETURN_URL_HOSTS.split(",").map((s) => s.trim());
    return allowed.includes(u.hostname);
  } catch {
    return false;
  }
}

export function serializeIntent(row: typeof paymentIntents.$inferSelect) {
  return {
    id: row.publicId,
    object: "payment_intent",
    status: row.status,
    amount: row.amountCents,
    currency: row.currency,
    return_url: row.returnUrl,
    metadata: row.metadata,
    last_error: row.lastError,
    client_secret: row.clientSecret,
    created: Math.floor(row.createdAt.getTime() / 1000),
    hosted_url: `${env.PUBLIC_BASE_URL}/hosted/${row.publicId}`,
  };
}

export const paymentIntentRoutes = new Hono();
paymentIntentRoutes.use("*", requireSecretKey);

paymentIntentRoutes.post("/", async (c) => {
  const account = getAccount(c);
  const body = createBody.parse(await c.req.json());
  if (!allowedReturnHost(body.return_url)) {
    throw new HTTPException(400, { message: "return_url host not allowed" });
  }

  const idempotencyKey = parseIdempotencyKey(c.req.header("idempotency-key"));

  const result = await withSystem(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx
        .select()
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.accountId, account.id),
            eq(paymentIntents.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (existing[0]) return { row: existing[0], replayed: true };
    }

    const behaviourHeader = c.req.header("x-turnstyle-behaviour");
    const simulatedBehavior = isBehaviour(behaviourHeader)
      ? behaviourHeader
      : "random";
    const publicId = newPaymentIntentId();
    const inserted = await tx
      .insert(paymentIntents)
      .values({
        publicId,
        clientSecret: newClientSecret(publicId),
        accountId: account.id,
        idempotencyKey,
        status: "requires_payment_method",
        amountCents: body.amount_cents,
        currency: body.currency.toLowerCase(),
        simulatedBehavior,
        returnUrl: body.return_url,
        metadata: body.metadata ?? {},
      })
      .returning();
    return { row: inserted[0]!, replayed: false };
  });

  return c.json(serializeIntent(result.row), result.replayed ? 200 : 201);
});

paymentIntentRoutes.get("/:id", async (c) => {
  const account = getAccount(c);
  const id = c.req.param("id");
  const row = await withSystem(async (tx) => {
    const rows = await tx
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.publicId, id),
          eq(paymentIntents.accountId, account.id),
        ),
      )
      .limit(1);
    return rows[0];
  });
  if (!row) throw new HTTPException(404, { message: "not found" });
  return c.json(serializeIntent(row));
});

paymentIntentRoutes.post("/:id/confirm", async (c) => {
  const account = getAccount(c);
  const id = c.req.param("id");
  const row = await withSystem(async (tx) => {
    const rows = await tx
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.publicId, id),
          eq(paymentIntents.accountId, account.id),
        ),
      )
      .limit(1);
    return rows[0];
  });
  if (!row) throw new HTTPException(404, { message: "not found" });
  if (row.status === "succeeded" || row.status === "failed") {
    return c.json(serializeIntent(row));
  }

  const plan = planBehaviour(row.simulatedBehavior as Behaviour);

  const updated = await withSystem(async (tx) => {
    if (plan.immediateStatus === "succeeded") {
      await tx.insert(charges).values({
        publicId: newChargeId(),
        paymentIntentId: row.id,
        accountId: row.accountId,
        status: "succeeded",
        amountCents: row.amountCents,
        currency: row.currency,
      });
    }
    const u = await tx
      .update(paymentIntents)
      .set({
        status: plan.immediateStatus,
        lastError:
          plan.immediateStatus === "failed"
            ? "card declined (simulated)"
            : null,
        updatedAt: new Date(),
      })
      .where(eq(paymentIntents.id, row.id))
      .returning();
    return u[0]!;
  });

  if (plan.outcome === "pending") {
    await enqueuePendingResolve(
      row.id,
      plan.eventualStatus ?? "succeeded",
      plan.delayMs,
    );
  } else {
    await fanoutIntentWebhook(row, plan.outcome, plan.delayMs);
  }

  return c.json(serializeIntent(updated));
});

// Shared between /confirm and the hosted-page submit handler. Inserts a
// webhook_deliveries row per matching endpoint and enqueues the worker.
export async function fanoutIntentWebhook(
  intent: typeof paymentIntents.$inferSelect,
  outcome: "succeeded" | "failed",
  delayMs: number,
) {
  const eventType =
    outcome === "succeeded"
      ? "payment_intent.succeeded"
      : "payment_intent.payment_failed";

  const deliveryIds = await withSystem(async (tx) => {
    const endpoints = await tx
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.accountId, intent.accountId));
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
                status: outcome,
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

  for (const id of deliveryIds) await enqueueWebhook(id, { delayMs });
}
