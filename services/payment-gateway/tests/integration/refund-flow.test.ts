// Integration: charge → refund → webhook delivery row.
import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { app, authHeaders, DEMO } from "../helpers/app";
import { withSystem, closeDb } from "@/db";
import { charges, paymentIntents } from "@/db/schema/payment_intents";
import { webhookDeliveries } from "@/db/schema/webhooks";
import { closeQueues } from "@/workers/queue";

afterAll(async () => {
  await closeQueues();
  await closeDb();
});

async function makeSucceededCharge(amount = 1000): Promise<string> {
  const create = await app.request("http://local/v1/payment_intents", {
    method: "POST",
    headers: { ...authHeaders(), "x-turnstyle-behaviour": "deterministic_success" },
    body: JSON.stringify({
      amount_cents: amount,
      currency: "usd",
      return_url: "http://localhost/return",
    }),
  });
  const intent = (await create.json()) as { id: string };
  await app.request(
    `http://local/v1/payment_intents/${intent.id}/confirm`,
    { method: "POST", headers: authHeaders() },
  );
  return await withSystem(async (tx) => {
    const piRow = await tx
      .select({ id: paymentIntents.id })
      .from(paymentIntents)
      .where(eq(paymentIntents.publicId, intent.id))
      .limit(1);
    const ch = await tx
      .select({ publicId: charges.publicId })
      .from(charges)
      .where(eq(charges.paymentIntentId, piRow[0]!.id))
      .limit(1);
    return ch[0]!.publicId;
  });
}

describe("refund flow", () => {
  test("happy path + webhook delivery row", async () => {
    const charge = await makeSucceededCharge(1000);
    const res = await app.request("http://local/v1/refunds", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ charge, amount_cents: 400 }),
    });
    expect(res.status).toBe(201);
    const j = (await res.json()) as { id: string; amount: number };
    expect(j.id).toMatch(/^re_test_/);
    expect(j.amount).toBe(400);

    const deliveries = await withSystem(async (tx) => {
      return tx
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.accountId, DEMO.accountId));
    });
    expect(deliveries.some((d) => d.eventType === "charge.refunded")).toBe(true);
  });

  test("over-refund rejected", async () => {
    const charge = await makeSucceededCharge(500);
    const res = await app.request("http://local/v1/refunds", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ charge, amount_cents: 999999 }),
    });
    expect(res.status).toBe(400);
  });

  test("idempotency replays", async () => {
    const charge = await makeSucceededCharge(1000);
    const key = `ref-${crypto.randomUUID()}`;
    const a = await app.request("http://local/v1/refunds", {
      method: "POST",
      headers: { ...authHeaders(), "idempotency-key": key },
      body: JSON.stringify({ charge, amount_cents: 100 }),
    });
    const b = await app.request("http://local/v1/refunds", {
      method: "POST",
      headers: { ...authHeaders(), "idempotency-key": key },
      body: JSON.stringify({ charge, amount_cents: 999 }),
    });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    const aj = (await a.json()) as { id: string };
    const bj = (await b.json()) as { id: string; amount: number };
    expect(bj.id).toBe(aj.id);
    expect(bj.amount).toBe(100);
  });

  test("refund on non-existent charge → 404", async () => {
    const res = await app.request("http://local/v1/refunds", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ charge: "ch_test_does_not_exist" }),
    });
    expect(res.status).toBe(404);
  });
});
