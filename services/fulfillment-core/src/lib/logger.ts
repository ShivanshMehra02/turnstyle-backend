// Single pino logger instance for the whole service. Tests pin it to
// silent so the unit suite isn't a wall of noise.

import pino from "pino";

export const logger = pino({
  name: "fulfillment-core",
  level:
    process.env.NODE_ENV === "test"
      ? "silent"
      : process.env.LOG_LEVEL ?? "info",
});
