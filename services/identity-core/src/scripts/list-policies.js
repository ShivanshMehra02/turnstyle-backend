#!/usr/bin/env node

/**
 * Lists all RLS policies in the database. Used by `db:check-rls` for
 * sanity-checking that every tenant-scoped table has the expected three
 * policies (nucleus_owner, nucleus_services, authenticated).
 *
 * Direct port from Hr_employee_service. Not implemented yet.
 */

require('dotenv').config();

async function main() {
  console.log('[list-policies] not implemented');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
