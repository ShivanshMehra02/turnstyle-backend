import { z } from "zod";
import "dotenv/config";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3000),
  // Postgres connection for auth-gateway's *private* database. Vendor
  // boundary: no other service has credentials for this DB, no other
  // service's tables live in it. The only thing it shares with the rest
  // of the platform is the cluster.
  AUTH_DATABASE_URL: z.string().url(),
  // Boot guardrail. The connected database must report this name from
  // `current_database()`, otherwise the service refuses to start. This
  // is the cheap insurance against an ops mistake mounting the wrong
  // URL and silently scribbling auth tables into identity-core's DB.
  EXPECTED_DATABASE_NAME: z.string().default("auth_gateway"),
  // JWT signing key (PEM, PKCS8). In a real Cognito deployment this is
  // managed by AWS. Locally it's the *bootstrap* secret: on first boot
  // we derive a JWK from it and store the row in `jwks_keys`. After
  // that the table is the runtime source of truth so rotation can live
  // in the DB without re-deploying.
  // Optional in dev: keys.ts mints an ephemeral RSA keypair when this
  // is empty/malformed and NODE_ENV !== 'production'. In prod the
  // keys.ts loader throws if it can't parse this value.
  JWT_PRIVATE_KEY_PEM: z.string().default(""),
  JWT_ISSUER: z.string().default("https://auth.turnstyle.local"),
  JWT_AUDIENCE: z.string().default("turnstyle"),
  // Shared secret for the internal admin REST surface. identity-core
  // signs every /_internal/admin/* request with this secret over an
  // HMAC-SHA256-based scheme. Same value MUST live in identity-core's
  // env. Min length matches a 256-bit key encoded as hex.
  INTERNAL_ADMIN_HMAC_SECRET: z.string().min(32),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
});

const env = schema.parse(process.env);
export default env;
