// Hono app factory: middleware chain + route mounts. Exported separately
// from src/index.ts so tests can spin up the app via app.request() without
// binding a port.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { apiReference } from "@scalar/hono-api-reference";
import { authMiddleware } from "./middleware/auth";
import { errorHandler } from "./middleware/error";
import { loggingMiddleware } from "./middleware/logging";
import { requestContextMiddleware } from "./middleware/request-context";
import { healthRoutes } from "./routes/health";
import { ticketRoutes } from "./routes/tickets";
import { buildOpenApiSpec } from "./openapi/spec";
import env from "../config/env";

export function buildHttpApp() {
  const app = new Hono();

  app.use("*", cors({
    origin: env.CORS_ORIGIN.split(','),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Request-Id', 'Idempotency-Key', 'Accept'],
    exposeHeaders: ['X-Request-Id'],
    credentials: true,
    maxAge: 86400,
  }));

  // Health is unauthenticated; mount it before the auth middleware.
  app.route("/", healthRoutes);

  // OpenAPI docs — unauthenticated, before auth middleware.
  app.get("/openapi.json", (c) => c.json(buildOpenApiSpec()));
  app.get(
    "/docs",
    apiReference({ spec: { url: "/openapi.json" }, pageTitle: "Support Core API Reference" }),
  );

  app.use("/v1/*", loggingMiddleware);
  app.use("/v1/*", authMiddleware);
  app.use("/v1/*", requestContextMiddleware);
  app.route("/", ticketRoutes);

  app.onError(errorHandler);
  return app;
}

export type App = ReturnType<typeof buildHttpApp>;
