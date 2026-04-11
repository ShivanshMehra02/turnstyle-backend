/*
 * Service endpoint resolution. From the host (running `make test-e2e`),
 * services are reached via localhost on the published ports. Inside
 * the compose network they would be reached via service names — those
 * URLs only work in scripts that run inside a sibling container.
 *
 * Tests can override any of these via env vars (useful when pointing
 * the suite at a remote staging env).
 */

const env = (key: string, fallback: string): string => process.env[key] ?? fallback;

export const endpoints = {
  authGateway: {
    http: env('E2E_AUTH_GATEWAY_HTTP', 'http://localhost:3000'),
  },
  identityCore: {
    http: env('E2E_IDENTITY_CORE_HTTP', 'http://localhost:3003'),
    grpc: env('E2E_IDENTITY_CORE_GRPC', 'localhost:50053'),
  },
  boxOffice: {
    http: env('E2E_BOX_OFFICE_HTTP', 'http://localhost:3001'),
    grpc: env('E2E_BOX_OFFICE_GRPC', 'localhost:50051'),
  },
  supportCore: {
    http: env('E2E_SUPPORT_CORE_HTTP', 'http://localhost:3002'),
    grpc: env('E2E_SUPPORT_CORE_GRPC', 'localhost:50052'),
  },
  fulfillmentCore: {
    http: env('E2E_FULFILLMENT_CORE_HTTP', 'http://localhost:3004'),
    grpc: env('E2E_FULFILLMENT_CORE_GRPC', 'localhost:50054'),
  },
  paymentGateway: {
    http: env('E2E_PAYMENT_GATEWAY_HTTP', 'http://localhost:4000'),
  },
  scannerIngest: {
    http: env('E2E_SCANNER_INGEST_HTTP', 'http://localhost:3005'),
    grpc: env('E2E_SCANNER_INGEST_GRPC', 'localhost:50055'),
  },
  postgres: {
    host: env('E2E_PG_HOST', 'localhost'),
    // Matches POSTGRES_HOST_PORT in .env.example. We publish Postgres
    // on 55432 (not 5432) to dodge collisions with a developer's
    // already-running local Postgres. This default MUST stay in
    // sync with the compose port mapping.
    port: Number(env('E2E_PG_PORT', '55432')),
    user: env('E2E_PG_USER', 'nucleus_owner'),
    password: env('E2E_PG_PASSWORD', 'nucleus_owner_dev'),
  },
};
