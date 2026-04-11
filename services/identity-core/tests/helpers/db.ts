// Test DB harness. The main sequelize connection runs as nucleus_services
// (matching the production container), so it cannot TRUNCATE most tables
// — RLS would block it. Setup/teardown opens a SECOND connection as
// nucleus_owner via raw pg.Client. The two connections are deliberately
// separate so a test can never accidentally do owner-level work through
// the same handle the handler under test uses.
//
// Application tests must NEVER call resetDb() inside a test body to
// "fix" RLS visibility — they must go through withTenantTxn the same
// way production does. resetDb() is a beforeEach/afterAll affordance
// only.

import { Pool } from 'pg';

let _ownerPool: Pool | null = null;

function ownerPool(): Pool {
  if (!_ownerPool) {
    _ownerPool = new Pool({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME || 'identity_core',
      user: process.env.DB_OWNER_USERNAME || 'nucleus_owner',
      password: process.env.DB_OWNER_PASSWORD || 'nucleus_owner_dev',
      max: 2,
    });
  }
  return _ownerPool;
}

const TENANT_TABLES = [
  'tenant_sync_jobs',
  'memberships',
  'users',
  'buyers',
  'tenants',
  'idempotency_keys',
];

// `GRANT nucleus_owner TO nucleus_services` is installed by the cluster
// init script (infra/postgres/init/01-roles.sql). Earlier versions of
// this helper re-issued the grant on every resetDb() for resilience,
// but under Postgres 16 nucleus_owner does NOT have the ADMIN option on
// its own membership, so the re-grant fails with "permission denied to
// grant role nucleus_owner". The init script is the single source of
// truth — if it didn't run, the test will fail when withOwnerTxn tries
// to SET LOCAL ROLE nucleus_owner, which is the correct failure mode.

export async function resetDb(): Promise<void> {
  const pool = ownerPool();
  await pool.query(
    `TRUNCATE TABLE ${TENANT_TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
}

export async function seedTenant(
  displayName: string,
  slug?: string,
): Promise<{ tenant_id: string }> {
  const pool = ownerPool();
  const result = await pool.query<{ id: string }>(
    `INSERT INTO tenants (id, name, slug, status, version, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 'active', 1, now(), now())
     RETURNING id`,
    [displayName, slug || `t-${Math.random().toString(36).slice(2, 10)}`],
  );
  const row = result.rows[0];
  if (!row) throw new Error('seedTenant: insert returned no row');
  return { tenant_id: row.id };
}

export async function dbAvailable(): Promise<boolean> {
  try {
    await ownerPool().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export async function closeOwnerPool(): Promise<void> {
  if (_ownerPool) {
    await _ownerPool.end();
    _ownerPool = null;
  }
}
