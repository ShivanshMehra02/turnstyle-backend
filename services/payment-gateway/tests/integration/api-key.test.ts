// Integration: API key auth against the seeded demo account + a freshly
// inserted disabled key. Exercises every branch of requireSecretKey
// against a real DB.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { app, authHeaders, DEMO } from "../helpers/app";
import { withOwner, closeDb } from "@/db";
import { apiKeys } from "@/db/schema/api_keys";

const DISABLED_KEY = "sk_test_disabled000000000000000000";

beforeAll(async () => {
  await withOwner(async (tx) => {
    const hash = await Bun.password.hash(DISABLED_KEY, "bcrypt");
    // Insert (or update) a revoked key for the demo account.
    const existing = await tx
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(eq(apiKeys.keyPrefix, DISABLED_KEY.slice(0, 16)))
      .limit(1);
    if (existing[0]) {
      await tx
        .update(apiKeys)
        .set({ revokedAt: new Date(), keyHash: hash })
        .where(eq(apiKeys.id, existing[0].id));
    } else {
      await tx.insert(apiKeys).values({
        accountId: DEMO.accountId,
        keyPrefix: DISABLED_KEY.slice(0, 16),
        keyHash: hash,
        kind: "secret",
        revokedAt: new Date(),
      });
    }
  });
});

afterAll(async () => {
  await closeDb();
});

const noop = () =>
  app.request("http://local/v1/payment_intents/pi_test_nope", {
    headers: authHeaders(),
  });

describe("api key auth", () => {
  test("valid key → 404 (auth passed)", async () => {
    const res = await noop();
    expect(res.status).toBe(404);
  });

  test("disabled key → 401", async () => {
    const res = await app.request(
      "http://local/v1/payment_intents/pi_test_nope",
      {
        headers: {
          authorization: `Bearer ${DISABLED_KEY}`,
          "content-type": "application/json",
        },
      },
    );
    expect(res.status).toBe(401);
  });

  test("unknown key → 401", async () => {
    const res = await app.request(
      "http://local/v1/payment_intents/pi_test_nope",
      {
        headers: {
          authorization: "Bearer sk_test_nonexistent00000000000000",
          "content-type": "application/json",
        },
      },
    );
    expect(res.status).toBe(401);
  });

  test("wrong-prefix (publishable on secret route) → 401", async () => {
    const res = await app.request(
      "http://local/v1/payment_intents/pi_test_nope",
      {
        headers: {
          authorization: `Bearer ${DEMO.publishableKey}`,
          "content-type": "application/json",
        },
      },
    );
    expect(res.status).toBe(401);
  });

  test("missing header → 401", async () => {
    const res = await app.request(
      "http://local/v1/payment_intents/pi_test_nope",
    );
    expect(res.status).toBe(401);
  });
});
