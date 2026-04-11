// Hono app factory: middleware chain + route mounts. Exported separately
// from src/index.ts so tests can spin up the app via app.request() without
// binding a port.
import { Hono } from "hono";
import { authMiddleware } from "./middleware/auth";
import { errorHandler } from "./middleware/error";
import { loggingMiddleware } from "./middleware/logging";
import { requestContextMiddleware } from "./middleware/request-context";
import { healthRoutes } from "./routes/health";
import { ticketRoutes } from "./routes/tickets";

export function buildHttpApp() {
  const app = new Hono();

  // Health is unauthenticated; mount it before the auth middleware.
  app.route("/", healthRoutes);

  app.use("/v1/*", loggingMiddleware);
  app.use("/v1/*", authMiddleware);
  app.use("/v1/*", requestContextMiddleware);
  app.route("/", ticketRoutes);

  app.onError(errorHandler);
  return app;
}

export type App = ReturnType<typeof buildHttpApp>;
