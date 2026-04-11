#!/usr/bin/env node

/**
 * Lists all RLS policies in the database. Used by `db:check-rls` for
 * sanity-checking that every tenant-scoped table has the expected three
 * policies (nucleus_owner, nucleus_services, authenticated).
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
    const { rows } = await client.query(`
      SELECT schemaname, tablename, policyname, roles, cmd
      FROM pg_policies
      ORDER BY tablename, policyname
    `);
    if (rows.length === 0) {
      console.log('(no RLS policies found)');
      return;
    }
    let lastTable = '';
    for (const r of rows) {
      if (r.tablename !== lastTable) {
        console.log(`\n${r.tablename}:`);
        lastTable = r.tablename;
      }
      console.log(
        `  ${r.policyname.padEnd(40)} ${String(r.cmd).padEnd(6)} roles=${r.roles}`
      );
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
