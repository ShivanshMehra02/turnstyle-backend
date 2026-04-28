// Hono app assembly. Exported as a function so tests can build a fresh
// app with mocked dependencies via app.request(...).

import { Hono } from "hono";
import { cors } from "hono/cors";
import { apiReference } from "@scalar/hono-api-reference";
import type { Queue } from "bullmq";
import { eq } from "drizzle-orm";
import { logger } from "../lib/logging/logger";
import env from "../config/env";
import { requestContext } from "./middleware/requestContext";
import { jwtMiddleware } from "./middleware/jwt";
import { eventsRoutes } from "./routes/events";
import { orderRoutes } from "./routes/orders";
import { seatsRoutes } from "./routes/seats";
import { testFixtureRoutes } from "./routes/test-fixtures";
import { testSyncFailureRoutes } from "./routes/__test__/sync-failure";
import { webhookRoutes } from "./routes/webhooks";
import { adminEventsRoutes } from "./routes/adminEvents";
import { staffJwtMiddleware } from "./middleware/staffJwt";
import { publicEventsRoutes } from "./routes/publicEvents";
import { buyerOrderRoutes } from "./routes/buyerOrders";
import { buildOpenApiSpec } from "./openapi/spec";
import type { OrderSaga } from "../sagas/orchestrator";
import type { FulfillmentClientWrapper } from "../grpc/clients/fulfillment";
import { createOwnerClient } from "../db";
import { orders } from "../db/schema";
import type { Queues } from "../workers/queues";

export interface AppDeps {
  saga: OrderSaga;
  fulfillment: FulfillmentClientWrapper;
  paymentWebhookQueue: Queue;
  queues?: Queues;
}

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.use("*", cors({
    origin: env.CORS_ORIGIN.split(','),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Request-Id', 'Idempotency-Key', 'Accept'],
    exposeHeaders: ['X-Request-Id'],
    credentials: true,
    maxAge: 86400,
  }));

  app.use("*", requestContext);

  app.get("/health", (c) => c.json({ ok: true, service: "box-office" }));
  app.get("/openapi.json", (c) => c.json(buildOpenApiSpec()));
  app.get(
    "/docs",
    apiReference({ url: "/openapi.json", pageTitle: "Box Office API Reference" }),
  );

  // Webhook receiver is UNAUTHENTICATED (HMAC-protected instead). It
  // must be mounted before the JWT middleware so the buyer-token check
  // does not block it.
  app.route("/", webhookRoutes({ paymentWebhookQueue: deps.paymentWebhookQueue }));
  app.route("/", testFixtureRoutes({ fulfillment: deps.fulfillment }));
  app.route("/", testSyncFailureRoutes());

  // Public events — no auth required. Mounted before JWT middleware.
  app.route("/v1/public", publicEventsRoutes);

  // Staff-protected admin surface. Mounted under /v1/admin with staff JWT.
  const adminApp = new Hono();
  adminApp.use("*", staffJwtMiddleware);
  adminApp.route(
    "/",
    adminEventsRoutes({ fulfillment: deps.fulfillment, queues: deps.queues }),
  );
  app.route("/v1/admin", adminApp);

  // Buyer-protected surface area. JWT applied here. Mounted under /v1
  // per the e2e contract: the e2e suite hits /v1/events, /v1/orders,
  // and /v1/events/:id/seats. No un-prefixed mirror — the pass-2
  // integration tests don't go through HTTP, they call the saga directly.
  const protectedApp = new Hono();
  protectedApp.use("*", jwtMiddleware);
  protectedApp.route("/", eventsRoutes);
  protectedApp.route("/", seatsRoutes({ fulfillment: deps.fulfillment }));
  protectedApp.route(
    "/",
    orderRoutes({ saga: deps.saga, fulfillment: deps.fulfillment }),
  );

  // Buyer order history — enriched cross-tenant read.
  protectedApp.route("/buyer", buyerOrderRoutes);

  // Buyer-scoped /me routes. Buyers are global (no tenant), so these
  // use the owner pool to query across tenants by buyer_id.
  protectedApp.get("/me/orders", async (c) => {
    const buyerId = c.get("buyerId" as never) as string;
    if (!buyerId) return c.json({ orders: [] });
    const rows = await createOwnerClient((tx) =>
      tx.select().from(orders).where(eq(orders.buyerId, buyerId)),
    );
    return c.json({ orders: rows });
  });

  app.route("/v1", protectedApp);

  // Global error handler so unhandled errors get logged + returned as JSON
  app.onError((err, c) => {
    logger.error({ err: err.message, stack: err.stack }, "unhandled HTTP error");
    return c.json({ error: "internal error", detail: err.message }, 500);
  });

  return app;
}
