import { z } from "zod";
import "dotenv/config";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3004),
  GRPC_PORT: z.coerce.number().default(50054),
  DB_HOST: z.string(),
  DB_PORT: z.coerce.number().default(5432),
  DB_NAME: z.string(),
  // DB_USERNAME / DB_PASSWORD are still honored by the Sequelize CLI
  // (.sequelizerc → src/config/sequelize.js). The Makefile overrides
  // them to nucleus_owner for migrations. The runtime ignores them and
  // uses the explicit three-pool credentials below.
  DB_USERNAME: z.string(),
  DB_PASSWORD: z.string(),
  NUCLEUS_OWNER_PASSWORD: z.string().default("nucleus_owner_dev"),
  NUCLEUS_SERVICES_PASSWORD: z.string().default("nucleus_services_dev"),
  AUTHENTICATED_PASSWORD: z.string().default("authenticated_dev"),
  AUTH_GATEWAY_JWKS_URL: z.string().url(),
  AUTH_GATEWAY_ISSUER: z.string().default("https://auth.turnstyle.local"),
  // The one outbound gRPC peer (filing tickets on refund failures)
  SUPPORT_CORE_GRPC_URL: z.string(),
  // Ticket projection fan-out target for scanner-ingest.
  SCANNER_INGEST_GRPC_URL: z.string().default("scanner-ingest:50055"),
  // HMAC secret for signing the QR JWT embedded in issued tickets.
  // DELIBERATELY separate from the auth-gateway JWT key — leaking the
  // ticket signing key must not grant arbitrary auth tokens.
  TICKET_QR_HMAC_SECRET: z.string().min(16),
});

const env = schema.parse(process.env);
export default env;
