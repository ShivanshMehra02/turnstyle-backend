import pino from "pino";

export const log = pino({
  name: "payment-gateway",
  level: process.env.LOG_LEVEL ?? "info",
});
