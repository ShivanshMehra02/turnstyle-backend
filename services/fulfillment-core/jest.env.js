// Default env for the unit/integration test runs. Loaded via Jest
// `setupFiles` so it lands in process.env BEFORE src/config/env.ts is
// imported. CI / local can still override by exporting first.
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.PORT = process.env.PORT || '3094';
process.env.GRPC_PORT = process.env.GRPC_PORT || '50094';
process.env.DB_HOST = process.env.DB_HOST || 'localhost';
process.env.DB_PORT = process.env.DB_PORT || '5432';
process.env.DB_NAME = process.env.DB_NAME || 'fulfillment_core';
process.env.DB_USERNAME = process.env.DB_USERNAME || 'postgres';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'postgres';
process.env.AUTH_GATEWAY_JWKS_URL =
  process.env.AUTH_GATEWAY_JWKS_URL || 'http://localhost:9999/.well-known/jwks.json';
process.env.SUPPORT_CORE_GRPC_URL =
  process.env.SUPPORT_CORE_GRPC_URL || 'localhost:50051';
process.env.TICKET_QR_HMAC_SECRET =
  process.env.TICKET_QR_HMAC_SECRET || 'test-ticket-qr-hmac-secret-please-change';
