// Jest setup. Sets the test connection role to nucleus_services so tests
// exercise the same RLS path the running container does. Owner-level
// setup (TRUNCATE/seed) goes through a side-channel pg.Client opened by
// tests/helpers/db.ts — never via SET ROLE on the main connection.
//
// IMPORTANT: env vars must be set BEFORE any import that touches @env
// (which is parsed at import time by zod). That's why these assignments
// live at the top of this file and use ||= to honor any explicit
// override the test runner already set.

process.env.NODE_ENV ||= 'test';
process.env.DB_HOST ||= 'localhost';
process.env.DB_PORT ||= '5432';
process.env.DB_NAME ||= 'identity_core';
process.env.DB_USERNAME ||= 'nucleus_services';
process.env.DB_PASSWORD ||= 'nucleus_services_dev';
process.env.DB_OWNER_USERNAME ||= 'nucleus_owner';
process.env.DB_OWNER_PASSWORD ||= 'nucleus_owner_dev';
process.env.REDIS_URL ||= 'redis://localhost:6379';
process.env.AUTH_GATEWAY_URL ||= 'http://localhost:1';
process.env.AUTH_GATEWAY_JWKS_URL ||= 'http://localhost:1/jwks';
process.env.INTERNAL_ADMIN_HMAC_SECRET ||= 'x'.repeat(64);
process.env.SUPPORT_CORE_GRPC_URL ||= 'localhost:1';
process.env.BOX_OFFICE_GRPC_URL ||= 'localhost:1';
process.env.FULFILLMENT_CORE_GRPC_URL ||= 'localhost:1';
process.env.SCANNER_INGEST_GRPC_URL ||= 'localhost:1';

import sequelize from '@/db/sequelize';
import { closeSyncClients } from '@/grpc/clients/sync.client';
import { closeVenueQueryClients } from '@/grpc/clients/venue-query.client';
import { closeOwnerPool } from './tests/helpers/db';

afterAll(async () => {
  await sequelize.close().catch(() => {});
  await closeOwnerPool().catch(() => {});
  closeSyncClients();
  closeVenueQueryClients();
});
