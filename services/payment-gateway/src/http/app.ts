// Hono app factory. Importable from index.ts (real server) and tests.
import { Hono } from "hono";
import { errorHandler } from "./middleware/error";
import { paymentIntentRoutes } from "./routes/payment_intents";
import { refundRoutes } from "./routes/refunds";
import { hostedRoutes } from "./routes/hosted";
import { webhookEndpointRoutes } from "./routes/webhook_endpoints";

export function createApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler);
  app.get("/health", (c) => c.json({ ok: true, service: "payment-gateway" }));
  app.get("/healthz", (c) => c.json({ ok: true })); // legacy alias
  app.route("/v1/payment_intents", paymentIntentRoutes);
  app.route("/v1/refunds", refundRoutes);
  app.route("/v1/webhook_endpoints", webhookEndpointRoutes);
  app.route("/hosted", hostedRoutes);
  return app;
}
