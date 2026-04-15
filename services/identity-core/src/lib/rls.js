'use strict';

// Shared RLS helpers for Sequelize migrations. Every tenant-scoped table
// gets the same three-policy template via `applyTenantPolicies`. Tables
// without a tenant_id (buyers, venues, sections, api_keys) use
// `applyVendorPolicies` which only grants nucleus_owner + nucleus_services.
//
// We don't import this from the migration JS files (sequelize-cli runs
// migrations one-at-a-time and resolves paths from src/migrations only),
// so each migration that needs RLS copies the four-line invocation
// inline. This file exists as documentation + a single place to update
// the SQL if the policy template changes.

async function applyTenantPolicies(queryInterface, table) {
  const sql = `
    ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;

    CREATE POLICY "${table}_owner_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_owner
      USING (true) WITH CHECK (true);

    CREATE POLICY "${table}_authenticated_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO authenticated
      USING (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())))
      WITH CHECK (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())));

    CREATE POLICY "${table}_system_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_services
      USING (tenant_id = auth.get_tenant_id())
      WITH CHECK (tenant_id = auth.get_tenant_id());

    GRANT SELECT, INSERT, UPDATE, DELETE ON "${table}" TO authenticated, nucleus_services;
  `;
  await queryInterface.sequelize.query(sql);
}

async function applyVendorPolicies(queryInterface, table) {
  const sql = `
    ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;

    CREATE POLICY "${table}_owner_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_owner
      USING (true) WITH CHECK (true);

    CREATE POLICY "${table}_system_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_services
      USING (true) WITH CHECK (true);

    GRANT SELECT, INSERT, UPDATE, DELETE ON "${table}" TO nucleus_services;
  `;
  await queryInterface.sequelize.query(sql);
}

async function dropTablePolicies(queryInterface, table) {
  await queryInterface.sequelize.query(`
    DROP POLICY IF EXISTS "${table}_owner_access" ON "${table}";
    DROP POLICY IF EXISTS "${table}_authenticated_access" ON "${table}";
    DROP POLICY IF EXISTS "${table}_system_access" ON "${table}";
    ALTER TABLE "${table}" DISABLE ROW LEVEL SECURITY;
  `);
}

// Venue ownership hybrid: platform venues (tenant_id IS NULL) are visible
// to everyone; organizer venues are scoped to the owning tenant. Sections
// and seats inherit visibility transitively through venue_id.
async function applyVenueOwnershipPolicies(queryInterface, table) {
  const sql = `
    ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;

    CREATE POLICY "${table}_owner_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_owner
      USING (true) WITH CHECK (true);

    CREATE POLICY "${table}_authenticated_access" ON "${table}"
      AS PERMISSIVE FOR SELECT TO authenticated
      USING (tenant_id IS NULL OR tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())));

    CREATE POLICY "${table}_system_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_services
      USING (tenant_id IS NULL OR tenant_id = auth.get_tenant_id())
      WITH CHECK (tenant_id IS NULL OR tenant_id = auth.get_tenant_id());

    GRANT SELECT, INSERT, UPDATE, DELETE ON "${table}" TO authenticated, nucleus_services;
  `;
  await queryInterface.sequelize.query(sql);
}

// Transitive venue ownership for child tables (sections, seats) that
// inherit visibility through their venue_id → venues join.
async function applyVenueChildPolicies(queryInterface, table) {
  const sql = `
    ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;

    CREATE POLICY "${table}_owner_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_owner
      USING (true) WITH CHECK (true);

    CREATE POLICY "${table}_system_access" ON "${table}"
      AS PERMISSIVE FOR ALL TO nucleus_services
      USING (true) WITH CHECK (true);

    GRANT SELECT, INSERT, UPDATE, DELETE ON "${table}" TO nucleus_services;
  `;
  await queryInterface.sequelize.query(sql);
}

module.exports = {
  applyTenantPolicies,
  applyVendorPolicies,
  applyVenueOwnershipPolicies,
  applyVenueChildPolicies,
  dropTablePolicies,
};
