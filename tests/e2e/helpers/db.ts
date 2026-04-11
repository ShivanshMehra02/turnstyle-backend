/*
 * Direct DB access for test setup/assertion ONLY. We log in as
 * nucleus_owner so RLS doesn't get in the way of arranging fixtures
 * or asserting cross-tenant invariants. Production code MUST NEVER
 * use nucleus_owner — see backend/docs/context/04-rls-and-roles.md.
 */

import { Client } from 'pg';
import { endpoints } from './endpoints.js';

export type PlatformDb =
  | 'identity_core'
  | 'box_office'
  | 'support_core'
  | 'fulfillment_core'
  | 'payment_gateway'
  | 'scanner_ingest'
  | 'auth_gateway';

export async function withOwner<T>(
  db: PlatformDb,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const user = db === 'auth_gateway' ? 'auth_gateway_owner' : 'nucleus_owner';
  const password =
    db === 'auth_gateway' ? 'auth_gateway_owner_dev' : 'nucleus_owner_dev';

  const client = new Client({
    host: endpoints.postgres.host,
    port: endpoints.postgres.port,
    user,
    password,
    database: db,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Truncate every tenant-scoped row across the platform DBs. Used by
 * tests that need a clean slate. CASCADE so we don't have to spell
 * out FK order. NEVER call this against staging.
 */
export async function resetPlatform(): Promise<void> {
  const platformDbs: PlatformDb[] = [
    'identity_core',
    'box_office',
    'support_core',
    'fulfillment_core',
    'payment_gateway',
    'scanner_ingest',
  ];
  for (const db of platformDbs) {
    await withOwner(db, async (client) => {
      const { rows } = await client.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables
         WHERE schemaname = 'public' AND tablename NOT LIKE 'sequelize%'
           AND tablename NOT LIKE 'alembic%'`,
      );
      if (rows.length === 0) return;
      const list = rows.map((r) => `"${r.tablename}"`).join(', ');
      await client.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
    });
  }
}
