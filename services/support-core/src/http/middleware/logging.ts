// Per-request log line with method, path, status, latency, correlation id.
import type { MiddlewareHandler } from "hono";
import { logger } from "../../lib/logging/logger";

export const loggingMiddleware: MiddlewareHandler = async (c, next) => {
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  logger.info(
    {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms,
      correlation_id: c.get("correlationId") ?? null,
    },
    "http",
  );
};
