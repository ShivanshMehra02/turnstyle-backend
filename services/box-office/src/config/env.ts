// Typed env loader. Imported everywhere as `@env`.
//
// Zod schema so a misconfigured environment fails loudly at boot rather
// than producing a confusing error inside a request handler.

import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3001),
  GRPC_PORT: z.coerce.number().default(50051),

  DATABASE_URL: z.string().url(),
  // Three-pool credentials (see docs/context/04-rls-and-roles.md). The base
  // DATABASE_URL supplies host/port/database; each pool swaps in its own
  // (role, password). Defaults match .env.example so local dev "just works".
  NUCLEUS_OWNER_PASSWORD: z.string().default("nucleus_owner_dev"),
  NUCLEUS_SERVICES_PASSWORD: z.string().default("nucleus_services_dev"),
  AUTHENTICATED_PASSWORD: z.string().default("authenticated_dev"),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),

  // Vendor boundary endpoints
  AUTH_GATEWAY_JWKS_URL: z.string().url().optional(),
  AUTH_GATEWAY_ISSUER: z.string().optional(),
  AUTH_GATEWAY_AUDIENCE: z.string().optional(),
  PAYMENT_GATEWAY_BASE_URL: z.string().url().default("http://localhost:4000"),
  PAYMENT_GATEWAY_API_KEY: z.string().default("sk_test_demosecret000000000000000000"),
  PAYMENT_GATEWAY_WEBHOOK_SECRET: z.string().default("dev-webhook-secret"),
  IDENTITY_CORE_HTTP_URL: z.string().url().default("http://localhost:3003"),

  // gRPC peers
  FULFILLMENT_CORE_GRPC_URL: z.string().default("localhost:50052"),
  SUPPORT_CORE_GRPC_URL: z.string().default("localhost:50053"),

  // Admin tenant for the bootstrap window inside migrate-first.
  ADMIN_TENANT_ID: z.string().uuid().default("00000000-0000-0000-0000-000000000001"),
  ADMIN_TENANT_NAME: z.string().default("Turnstyle Admin"),

  HOLD_TTL_SECONDS: z.coerce.number().default(600), // 10 minutes
  PAYMENT_DEADLINE_SECONDS: z.coerce.number().default(60 * 60 * 24), // 24h

  // Crash-recovery worker. Sweep cadence + how stale a row must be
  // before it qualifies. Default grace is 60s so a normal saga step
  // (sub-second) is never picked up by recovery; tests can override to 0.
  CRASH_RECOVERY_INTERVAL_MS: z.coerce.number().default(30_000),
  CRASH_RECOVERY_GRACE_SECONDS: z.coerce.number().default(60),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
});

const env = schema.parse(process.env);
export default env;
export type Env = typeof env;
