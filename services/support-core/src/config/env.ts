import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3002),
  GRPC_PORT: z.coerce.number().default(50052),
  // Runtime DB URL. In dev/test/prod this MUST be the nucleus_services role
  // — never nucleus_owner. RLS depends on it.
  DATABASE_URL: z.string().url(),
  // Three-pool credentials (see docs/context/04-rls-and-roles.md).
  // DATABASE_URL supplies host/port/database; each pool swaps in its
  // own (role, password). Defaults match .env.example.
  NUCLEUS_OWNER_PASSWORD: z.string().default("nucleus_owner_dev"),
  NUCLEUS_SERVICES_PASSWORD: z.string().default("nucleus_services_dev"),
  AUTHENTICATED_PASSWORD: z.string().default("authenticated_dev"),
  // Owner DB URL. Optional — still honored by the migration scripts
  // under src/db/setup/*.ts and tests/helpers/db.ts for legacy
  // reasons. New code should go through createOwnerClient() instead.
  OWNER_DATABASE_URL: z.string().url().optional(),
  REDIS_URL: z.string().url(),
  AUTH_GATEWAY_JWKS_URL: z.string().url(),
  AUTH_GATEWAY_ISSUER: z.string().default("https://auth.turnstyle.local"),
  // Shared secret presented by service principals (other backends) on the
  // x-service-token gRPC metadata header. Bypasses JWT verification but is
  // still subject to allow-listing in the auth interceptor.
  SERVICE_SHARED_SECRET: z.string().min(16).default("dev-service-secret-change-me"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
});

const env = schema.parse(process.env);
export default env;
