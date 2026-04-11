// Browser-facing hosted payment page. No API auth — possession of the
// intent's public id is the only credential, matching how Stripe's
// hosted Checkout URL works.
//
// GET  /hosted/:intent_id         — render the page
// POST /hosted/:intent_id/submit  — run the simulated behaviour, redirect
//                                   back to the merchant return URL,
//                                   independently fire the webhook.
//
// PAYMENTS.md is the contract for the path naming. The prompt's
// /checkout/:id is treated as a planning-doc misnomer; PAYMENTS.md is
// the source of truth.
import { Hono } from "hono";
import { html, raw } from "hono/html";
import { eq } from "drizzle-orm";
import { withSystem } from "@/db";
import { paymentIntents, charges } from "@/db/schema/payment_intents";
import {
  BEHAVIOURS,
  isBehaviour,
  planBehaviour,
  type Behaviour,
} from "@/lib/behaviours";
import { newChargeId } from "@/lib/ids";
import { enqueuePendingResolve } from "@/workers/queue";
import { fanoutIntentWebhook } from "./payment_intents";

export const hostedRoutes = new Hono();

hostedRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  const intent = await withSystem(async (tx) => {
    const rows = await tx
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.publicId, id))
      .limit(1);
    return rows[0];
  });
  if (!intent) return c.text("not found", 404);
  if (intent.status === "succeeded" || intent.status === "failed") {
    return c.text("intent already resolved", 410);
  }

  const amountStr = (intent.amountCents / 100).toFixed(2);
  const options = BEHAVIOURS.map((b) =>
    raw(
      `<option value="${b}"${
        b === intent.simulatedBehavior ? " selected" : ""
      }>${b}</option>`,
    ),
  );

  return c.html(
    html`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Turnstyle Pay — ${intent.publicId}</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 480px; margin: 4em auto; padding: 0 1em; }
    .card { border: 1px solid #ddd; border-radius: 8px; padding: 1.5em; }
    h1 { font-size: 1.2em; margin-top: 0; }
    .amount { font-size: 2em; font-weight: 600; }
    label { display: block; margin: 1em 0 .25em; font-size: .9em; color: #555; }
    select, button { width: 100%; padding: .6em; font-size: 1em; }
    button { margin-top: 1em; background: #635bff; color: white; border: 0; border-radius: 6px; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Turnstyle Pay</h1>
    <p>Pay <span class="amount">${amountStr} ${raw(intent.currency.toUpperCase())}</span></p>
    <form method="POST" action="/hosted/${intent.publicId}/submit">
      <label for="behaviour">Simulated behaviour</label>
      <select name="behaviour" id="behaviour">${options}</select>
      <button type="submit">Pay</button>
    </form>
  </div>
</body>
</html>`,
  );
});

// Test-only endpoint: JSON-driven payment completion for e2e tests.
// POST /hosted/:id/__test__/complete { result: 'succeed' | 'fail' }
hostedRoutes.post("/:id/__test__/complete", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json<{ result: string }>();

  const initial = await withSystem(async (tx) => {
    const rows = await tx
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.publicId, id))
      .limit(1);
    return rows[0];
  });
  if (!initial) return c.json({ error: "not found" }, 404);
  if (initial.status === "succeeded" || initial.status === "failed") {
    return c.json({ status: initial.status });
  }

  const outcome = body.result === "succeed" ? "succeeded" : "failed";

  await withSystem(async (tx) => {
    if (outcome === "succeeded") {
      await tx.insert(charges).values({
        publicId: newChargeId(),
        paymentIntentId: initial.id,
        accountId: initial.accountId,
        status: "succeeded",
        amountCents: initial.amountCents,
        currency: initial.currency,
      });
    }
    await tx
      .update(paymentIntents)
      .set({
        status: outcome,
        lastError: outcome === "failed" ? "card declined (test)" : null,
        updatedAt: new Date(),
      })
      .where(eq(paymentIntents.id, initial.id));
  });

  await fanoutIntentWebhook(initial, outcome, 0);

  return c.json({ status: outcome, payment_intent: initial.publicId });
});

hostedRoutes.post("/:id/submit", async (c) => {
  const id = c.req.param("id");
  const initial = await withSystem(async (tx) => {
    const rows = await tx
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.publicId, id))
      .limit(1);
    return rows[0];
  });
  if (!initial) return c.text("not found", 404);
  if (initial.status === "succeeded" || initial.status === "failed") {
    return c.text("intent already resolved", 410);
  }

  const form = await c.req.formData();
  const override = form.get("behaviour")?.toString();
  const behaviour: Behaviour = isBehaviour(override)
    ? override
    : (initial.simulatedBehavior as Behaviour);
  const plan = planBehaviour(behaviour);

  await withSystem(async (tx) => {
    if (plan.immediateStatus === "succeeded") {
      await tx.insert(charges).values({
        publicId: newChargeId(),
        paymentIntentId: initial.id,
        accountId: initial.accountId,
        status: "succeeded",
        amountCents: initial.amountCents,
        currency: initial.currency,
      });
    }
    await tx
      .update(paymentIntents)
      .set({
        status: plan.immediateStatus,
        simulatedBehavior: behaviour,
        lastError:
          plan.immediateStatus === "failed"
            ? "card declined (simulated)"
            : null,
        updatedAt: new Date(),
      })
      .where(eq(paymentIntents.id, initial.id));
  });

  if (plan.outcome === "pending") {
    await enqueuePendingResolve(
      initial.id,
      plan.eventualStatus ?? "succeeded",
      plan.delayMs,
    );
  } else {
    await fanoutIntentWebhook(initial, plan.outcome, plan.delayMs);
  }

  const returnUrl = new URL(initial.returnUrl);
  returnUrl.searchParams.set("payment_intent", initial.publicId);
  returnUrl.searchParams.set(
    "status",
    plan.outcome === "pending" ? "processing" : plan.outcome,
  );
  return c.redirect(returnUrl.toString(), 303);
});
