// Phase 005: seed demo data.
//
// One demo account, a publishable + secret API key pair (bcrypt-hashed
// at runtime so plaintext keys never sit in version control), and one
// webhook endpoint pointing at box-office's local webhook receiver.
//
// The webhook secret matches box-office's `PAYMENT_GATEWAY_WEBHOOK_SECRET`
// default ("dev-webhook-secret") so the local stack verifies signatures
// out of the box. The IDs are deterministic so box-office's seed/config
// can hard-reference them.
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import env from "@env";
import { accounts, apiKeys } from "../schema/api_keys";
import { webhookEndpoints } from "../schema/webhooks";

export const DEMO = {
  accountId: "00000000-0000-0000-0000-000000000001",
  accountPublicId: "acct_test_demo",
  publishableKey: "pk_test_demopublic000000000000000000",
  secretKey: "sk_test_demosecret000000000000000000",
  webhookEndpointId: "00000000-0000-0000-0000-000000000010",
  webhookSecret: "dev-payment-webhook-secret-change-me-now",
  webhookUrl: "http://box-office:3001/webhooks/payment-gateway",
};

const client = postgres(env.DATABASE_URL, { max: 1, prepare: false });
const db = drizzle(client);

try {
  // Run as nucleus_owner so the seed bypasses RLS and table grants.
  await db.execute(sql.raw(`SET ROLE nucleus_owner`));

  const existing = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.id, DEMO.accountId))
    .limit(1);

  if (existing.length > 0) {
    console.log("[seed] demo account already present, skipping");
  } else {
    await db.insert(accounts).values({
      id: DEMO.accountId,
      publicId: DEMO.accountPublicId,
      displayName: "Demo Account",
    });

    const pkHash = await Bun.password.hash(DEMO.publishableKey, "bcrypt");
    const skHash = await Bun.password.hash(DEMO.secretKey, "bcrypt");
    await db.insert(apiKeys).values([
      {
        accountId: DEMO.accountId,
        keyPrefix: DEMO.publishableKey.slice(0, 16),
        keyHash: pkHash,
        kind: "publishable",
      },
      {
        accountId: DEMO.accountId,
        keyPrefix: DEMO.secretKey.slice(0, 16),
        keyHash: skHash,
        kind: "secret",
      },
    ]);

    await db.insert(webhookEndpoints).values({
      id: DEMO.webhookEndpointId,
      publicId: "we_test_demo",
      accountId: DEMO.accountId,
      url: DEMO.webhookUrl,
      secret: DEMO.webhookSecret,
      enabledEvents: [
        "payment_intent.succeeded",
        "payment_intent.payment_failed",
        "charge.refunded",
      ],
    });

    console.log("[seed] inserted demo account, api keys, webhook endpoint");
  }
} finally {
  await client.end({ timeout: 5 });
}
