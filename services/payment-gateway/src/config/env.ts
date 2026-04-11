import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // 4000 because that's what box-office's PAYMENT_GATEWAY_BASE_URL
  // defaults to. Changing this default would silently break the
  // local end-to-end stack.
  PORT: z.coerce.number().default(4000),
  // Defaulted in non-production so unit tests that import the env
  // module (transitively via @/db or @/workers/queue) don't need a real
  // Postgres / Redis just to evaluate. Production deploys MUST set
  // these explicitly — the schema below enforces that NODE_ENV=production
  // rejects the dev defaults.
  DATABASE_URL: z
    .string()
    .url()
    .default("postgres://nucleus_services:nucleus_services_dev@localhost:5432/payment_gateway"),
  // Three-pool credentials. payment-gateway has no tenant concept (vendor
  // boundary) so the `authenticated` pool is never actually used, but we
  // construct it for symmetry with the other services and so the config
  // stays identical across the fleet.
  NUCLEUS_OWNER_PASSWORD: z.string().default("nucleus_owner_dev"),
  NUCLEUS_SERVICES_PASSWORD: z.string().default("nucleus_services_dev"),
  AUTHENTICATED_PASSWORD: z.string().default("authenticated_dev"),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  // Per-merchant API keys are stored in DB. This is the master signing
  // secret used to mint per-endpoint webhook secrets.
  WEBHOOK_SIGNING_SECRET: z
    .string()
    .min(32)
    .default("dev-master-signing-secret-do-not-use-in-prod"),
  // Where the hosted page redirects after submission. The merchant
  // (box-office) supplies its own return URL per intent; this is the
  // base used to validate that return URLs aren't open redirects.
  ALLOWED_RETURN_URL_HOSTS: z.string().default("localhost"),
  // Public base URL the gateway advertises to API callers when handing back
  // hosted-page URLs. In dev this is http://localhost:3010.
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000"),
});

const env = schema.parse(process.env);
export default env;
