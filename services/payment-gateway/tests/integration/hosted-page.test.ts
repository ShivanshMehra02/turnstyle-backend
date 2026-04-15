// Integration: hosted page GET + every submit outcome.
import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { app, authHeaders } from "../helpers/app";
import { withSystem, closeDb } from "@/db";
import { paymentIntents } from "@/db/schema/payment_intents";
import { closeQueues } from "@/workers/queue";

afterAll(async () => {
  await closeQueues();
  await closeDb();
});

async function newIntent(behaviour: string): Promise<{ id: string }> {
  const res = await app.request("http://local/v1/payment_intents", {
    method: "POST",
    headers: { ...authHeaders(), "x-turnstyle-behaviour": behaviour },
    body: JSON.stringify({
      amount_cents: 1234,
      currency: "usd",
      return_url: "http://localhost/return",
    }),
  });
  return (await res.json()) as { id: string };
}

async function submit(id: string, behaviour: string): Promise<Response> {
  const form = new FormData();
  form.set("behaviour", behaviour);
  return app.request(`http://local/hosted/${id}/submit`, {
    method: "POST",
    body: form,
    redirect: "manual",
  });
}

describe("hosted page", () => {
  test("GET renders amount + currency", async () => {
    const { id } = await newIntent("deterministic_success");
    const res = await app.request(`http://local/hosted/${id}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("12.34");
    expect(html).toContain("USD");
    expect(html).toContain('action="/hosted/');
  });

  test("GET 404 on unknown id", async () => {
    const res = await app.request("http://local/hosted/pi_test_nope");
    expect(res.status).toBe(404);
  });

  test("submit deterministic_success → 303 + intent succeeded", async () => {
    const { id } = await newIntent("deterministic_success");
    const res = await submit(id, "deterministic_success");
    expect(res.status).toBe(303);
    expect(res.headers.get("location") ?? "").toContain("status=succeeded");
    const row = await withSystem(async (tx) =>
      (
        await tx
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.publicId, id))
          .limit(1)
      )[0],
    );
    expect(row?.status).toBe("succeeded");
  });

  test("submit deterministic_failure → intent failed", async () => {
    const { id } = await newIntent("deterministic_failure");
    const res = await submit(id, "deterministic_failure");
    expect(res.status).toBe(303);
    expect(res.headers.get("location") ?? "").toContain("status=failed");
    const row = await withSystem(async (tx) =>
      (
        await tx
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.publicId, id))
          .limit(1)
      )[0],
    );
    expect(row?.status).toBe("failed");
    expect(row?.lastError).toContain("declined");
  });

  test("submit pending_then_resolve → intent processing", async () => {
    const { id } = await newIntent("pending_then_resolve");
    const res = await submit(id, "pending_then_resolve");
    expect(res.status).toBe(303);
    expect(res.headers.get("location") ?? "").toContain("status=processing");
    const row = await withSystem(async (tx) =>
      (
        await tx
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.publicId, id))
          .limit(1)
      )[0],
    );
    expect(row?.status).toBe("processing");
  });

  test("submit on already-resolved intent → 410", async () => {
    const { id } = await newIntent("deterministic_success");
    await submit(id, "deterministic_success");
    const second = await submit(id, "deterministic_success");
    expect(second.status).toBe(410);
  });
});
