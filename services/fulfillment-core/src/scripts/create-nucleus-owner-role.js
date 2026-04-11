#!/usr/bin/env node

/**
 * Creates the nucleus_owner + nucleus_services + authenticated postgres
 * roles, and the auth helper functions/schema that the RLS policies in
 * src/lib/rls.js reference. Must run before `sequelize-cli db:migrate`.
 *
 * Idempotent — safe to run repeatedly.
 */

require('dotenv').config();
const { Client } = require('pg');

async function main() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await client.connect();

  try {
    for (const role of ['nucleus_owner', 'nucleus_services', 'authenticated']) {
      const { rows } = await client.query(
        `SELECT 1 FROM pg_roles WHERE rolname = $1`,
        [role]
      );
      if (rows.length === 0) {
        await client.query(`CREATE ROLE "${role}" NOLOGIN`);
        console.log(`[create-nucleus-owner-role] created role ${role}`);
      }
    }

    await client.query(`GRANT nucleus_owner TO "${process.env.DB_USERNAME}"`);

    // Auth schema + GUC accessors used by RLS policies in src/lib/rls.js.
    await client.query(`CREATE SCHEMA IF NOT EXISTS auth`);
    await client.query(`
      CREATE OR REPLACE FUNCTION auth.get_tenant_id() RETURNS uuid AS $$
        SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
      $$ LANGUAGE sql STABLE;
    `);
    await client.query(`
      CREATE OR REPLACE FUNCTION auth.get_user_id() RETURNS uuid AS $$
        SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
      $$ LANGUAGE sql STABLE;
    `);
    // identity-core owns the real impl. Locally we return the GUC tenant
    // so the policy passes for the only path in use here (s2s).
    await client.query(`
      CREATE OR REPLACE FUNCTION auth.user_tenant_ids(uid uuid) RETURNS uuid[] AS $$
        SELECT ARRAY[auth.get_tenant_id()]
      $$ LANGUAGE sql STABLE;
    `);

    await client.query(
      `GRANT USAGE ON SCHEMA auth TO nucleus_services, authenticated`
    );
    await client.query(
      `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO nucleus_services, authenticated`
    );

    console.log('[create-nucleus-owner-role] ok');
  } finally {
    await client.end();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
