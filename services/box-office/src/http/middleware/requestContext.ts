// Generates a correlation id per request and stashes it on c.var so
// downstream layers (logging, gRPC client wrappers) can read it.

import type { MiddlewareHandler } from "hono";
import { newCorrelationId } from "../../grpc/utils/context";

export const requestContext: MiddlewareHandler = async (c, next) => {
  const incoming = c.req.header("x-correlation-id");
  c.set("correlationId", incoming ?? newCorrelationId());
  await next();
};
