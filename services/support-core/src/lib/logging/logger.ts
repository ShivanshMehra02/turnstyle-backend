// Pino root logger. Pretty-print in dev, JSON in production.
import pino from "pino";
import env from "../../config/env";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : "info",
  base: { service: "support-core" },
  ...(env.NODE_ENV === "development"
    ? {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "SYS:HH:MM:ss" },
        },
      }
    : {}),
});

export function withCorrelation(correlationId: string) {
  return logger.child({ correlation_id: correlationId });
}

export type Logger = typeof logger;
