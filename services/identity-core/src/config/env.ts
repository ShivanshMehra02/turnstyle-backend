import { z } from "zod";
import "dotenv/config";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3003),
  GRPC_PORT: z.coerce.number().default(50053),
  DB_HOST: z.string(),
  DB_PORT: z.coerce.number().default(5432),
  DB_NAME: z.string(),
  // DB_USERNAME / DB_PASSWORD still exist for the Sequelize CLI
  // (.sequelizerc → src/config/sequelize.js) which only understands
  // a single role. For the runtime, we ignore these and use the
  // three role-specific passwords below. docker-compose still sets
  // DB_USERNAME=nucleus_services so the CLI defaults are sensible
  // for dev workflows; migrations are run with
  // DB_USERNAME=nucleus_owner override from the Makefile.
  DB_USERNAME: z.string(),
  DB_PASSWORD: z.string(),
  // Three-pool credentials (see docs/context/04-rls-and-roles.md).
  // Runtime request handlers construct three Sequelize instances
  // from these.
  NUCLEUS_OWNER_PASSWORD: z.string().default("nucleus_owner_dev"),
  NUCLEUS_SERVICES_PASSWORD: z.string().default("nucleus_services_dev"),
  AUTHENTICATED_PASSWORD: z.string().default("authenticated_dev"),
  REDIS_URL: z.string().url(),
  AUTH_GATEWAY_JWKS_URL: z.string().url(),
  // Issuer/audience that auth-gateway signs JWTs with (see
  // services/auth-gateway/src/config/env.ts — the JWT_ISSUER and
  // JWT_AUDIENCE defaults have to match). aws-jwt-verify validates
  // these on every verify() call.
  JWT_ISSUER: z.string().default("https://auth.turnstyle.local"),
  JWT_AUDIENCE: z.string().default("turnstyle"),
  // Platform-admin bearer stub. In dev/test we accept either a real
  // JWT with the platform-admin group OR an exact match against this
  // magic string — the e2e suite mints requests with it via
  // tests/e2e/helpers/auth.ts::adminBearer(). Production deployments
  // should leave it unset so only real tokens are accepted.
  DEV_ADMIN_BEARER: z.string().default("dev-admin-bearer-stub"),
  // Base URL for the auth-gateway internal admin API. identity-core
  // calls /_internal/admin/* on this URL when provisioning or
  // mutating credential rows. The dependency is one-way:
  // identity-core → auth-gateway, never the reverse.
  AUTH_GATEWAY_URL: z.string().url(),
  AUTH_GATEWAY_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  // Shared secret for HMAC-signing internal admin requests. MUST
  // match auth-gateway's INTERNAL_ADMIN_HMAC_SECRET.
  INTERNAL_ADMIN_HMAC_SECRET: z.string().min(32),
  // Shared secret for service-to-service gRPC calls. MUST match
  // support-core's SERVICE_SHARED_SECRET.
  SERVICE_SHARED_SECRET: z.string().min(16).default("dev-service-shared-secret-change-me"),
  // Downstream sync targets
  SUPPORT_CORE_GRPC_URL: z.string(),
  BOX_OFFICE_GRPC_URL: z.string(),
  FULFILLMENT_CORE_GRPC_URL: z.string(),
  SCANNER_INGEST_GRPC_URL: z.string(),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
});

const env = schema.parse(process.env);
export default env;
