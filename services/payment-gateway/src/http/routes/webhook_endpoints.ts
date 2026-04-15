// Webhook endpoint registration. Authed (caller's secret key).
//
// The endpoint secret is generated server-side and returned in the
// response **once**. Subsequent retrievals do not include it. This
// matches Stripe's behaviour and is the only piece of state the caller
// (box-office) needs to verify incoming webhook signatures.
import { Hono } from "hono";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { withSystem } from "@/db";
import { webhookEndpoints } from "@/db/schema/webhooks";
import { newWebhookEndpointId } from "@/lib/ids";
import { requireSecretKey, getAccount } from "../middleware/auth";

export const createWebhookEndpointBody = z.object({
  url: z.string().url(),
  enabled_events: z.array(z.string()).nonempty(),
});

export const webhookEndpointRoutes = new Hono();
webhookEndpointRoutes.use("*", requireSecretKey);

webhookEndpointRoutes.post("/", async (c) => {
  const account = getAccount(c);
  const input = createWebhookEndpointBody.parse(await c.req.json());
  const secret = `whsec_${randomBytes(24).toString("hex")}`;

  const inserted = await withSystem(async (tx) => {
    const rows = await tx
      .insert(webhookEndpoints)
      .values({
        publicId: newWebhookEndpointId(),
        accountId: account.id,
        url: input.url,
        secret,
        enabledEvents: input.enabled_events,
      })
      .returning();
    return rows[0]!;
  });

  return c.json(
    {
      id: inserted.publicId,
      object: "webhook_endpoint",
      url: inserted.url,
      enabled_events: inserted.enabledEvents,
      // Returned once at creation; never echoed again.
      secret,
      created: Math.floor(inserted.createdAt.getTime() / 1000),
    },
    201,
  );
});
