// payment-gateway entrypoint.
//
// Vendor boundary service. Stand-in for Stripe Checkout. Wires the Hono app
// (server-to-server JSON API at /v1/* + browser-facing hosted page at
// /hosted/*) and the BullMQ webhook delivery worker. Not implemented yet.
//
// See backend/docs/architecture/PAYMENTS.md for the contract.

import env from "@env";
import { createApp } from "./http/app";
import { log } from "./lib/log";
import { startWebhookWorker } from "./workers/webhook_delivery";
import { startPendingResolveWorker } from "./workers/pending_resolve";

const app = createApp();

const webhookWorker = startWebhookWorker();
const pendingWorker = startPendingResolveWorker();

const server = Bun.serve({
  port: env.PORT,
  fetch: app.fetch,
});

log.info({ port: server.port }, "payment-gateway listening");

const shutdown = async () => {
  log.info("shutting down");
  await Promise.allSettled([webhookWorker.close(), pendingWorker.close()]);
  server.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
