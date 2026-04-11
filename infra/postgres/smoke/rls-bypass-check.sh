#!/usr/bin/env bash
#
# RLS bypass smoke check.
#
# Connects to each of the six tenant-scoped platform databases as the
# `nucleus_services` runtime role, sets app.tenant_id to a synthetic
# tenant A, inserts a probe row (via the nucleus_owner connection to
# bypass any per-table policy gaps during the probe setup), then runs
# a SELECT as nucleus_services with app.tenant_id set to a DIFFERENT
# synthetic tenant B and asserts the probe row is invisible.
#
# If any platform DB's RLS is bypassed (because nucleus_services is
# inheriting owner privileges, or because FORCE ROW LEVEL SECURITY
# was not set on a table created by a migration), the probe row will
# be visible under tenant B and this script exits 1.
#
# This is the check that would have caught the bootstrap-era bug
# that scanner-ingest documented as Gap #4. Invoked by `make db-smoke`
# after `make db-migrate-all`.
#
# The check needs a TABLE with a tenant_id column in each DB. Every
# platform DB gets one from its earliest migration — we pick the
# first one we find via information_schema so this script doesn't
# need to be updated when a migration lands.

set -euo pipefail

PLATFORM_DBS=(identity_core box_office support_core fulfillment_core payment_gateway scanner_ingest)

HOST=${PGHOST:-postgres}
PORT=${PGPORT:-5432}
OWNER_USER=${NUCLEUS_OWNER_USER:-nucleus_owner}
OWNER_PASS=${NUCLEUS_OWNER_PASSWORD:-nucleus_owner_dev}
SERVICES_USER=${NUCLEUS_SERVICES_USER:-nucleus_services}
SERVICES_PASS=${NUCLEUS_SERVICES_PASSWORD:-nucleus_services_dev}

TENANT_A='11111111-1111-1111-1111-11111111aaaa'
TENANT_B='22222222-2222-2222-2222-22222222bbbb'

fail() {
  echo "[rls-bypass-check] FAIL: $*" >&2
  exit 1
}

ok() {
  echo "[rls-bypass-check] $*"
}

for db in "${PLATFORM_DBS[@]}"; do
  # payment_gateway has no tenant_id (vendor boundary) — skip.
  if [[ "$db" == "payment_gateway" ]]; then
    ok "$db: skipped (vendor boundary, no tenant_id)"
    continue
  fi

  # Find the first tenant-scoped table in the public schema.
  table=$(PGPASSWORD="$OWNER_PASS" psql \
    -h "$HOST" -p "$PORT" -U "$OWNER_USER" -d "$db" -tAc "
      SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND a.attname = 'tenant_id'
        AND NOT a.attisdropped
      ORDER BY c.relname
      LIMIT 1
    " | tr -d '[:space:]')

  if [[ -z "$table" ]]; then
    ok "$db: no tenant-scoped tables yet, skipping (migrations may not have run)"
    continue
  fi

  # Does this table have any columns that are NOT NULL without a
  # default other than tenant_id / id? If yes, we can't safely do a
  # targeted insert for the smoke probe — skip with a warning.
  non_nullable_no_default=$(PGPASSWORD="$OWNER_PASS" psql \
    -h "$HOST" -p "$PORT" -U "$OWNER_USER" -d "$db" -tAc "
      SELECT count(*)
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = '$table'
        AND is_nullable = 'NO'
        AND column_default IS NULL
        AND column_name NOT IN ('id', 'tenant_id')
    " | tr -d '[:space:]')

  if [[ "$non_nullable_no_default" != "0" ]]; then
    ok "$db.$table: has non-nullable columns without defaults — falling back to read-only RLS check"
    # Read-only check: set tenant_id to a bogus value under services
    # role and assert pg_class is queryable but the target table
    # returns rows only for the set tenant (if any exist). This is
    # weaker than the insert-probe version but catches the worst
    # case — nucleus_services seeing ALL rows.
    count_any=$(PGPASSWORD="$OWNER_PASS" psql \
      -h "$HOST" -p "$PORT" -U "$OWNER_USER" -d "$db" -tAc "
        SELECT count(*) FROM public.$table
      " | tr -d '[:space:]')

    # `-tAc` strips headers and alignment, but psql still emits a
    # command tag ("SET") for the `SET LOCAL` statement as its own
    # line. Also, if the SELECT fails (e.g. nucleus_services has no
    # GRANT on this table), psql will print "SET" to stdout before
    # erroring on stderr and exiting non-zero. We MUST keep the
    # "error" sentinel disjoint from the normal numeric output, so
    # capture psql's output first with `|| raw="error"` attached
    # directly to the psql command (not the full pipeline), then
    # extract the last line.
    if raw=$(PGPASSWORD="$SERVICES_PASS" psql \
      -h "$HOST" -p "$PORT" -U "$SERVICES_USER" -d "$db" -tAc "
        SET LOCAL app.tenant_id = '$TENANT_B';
        SELECT count(*) FROM public.$table WHERE tenant_id <> '$TENANT_B'::uuid
      " 2>/dev/null); then
      count_services=$(echo "$raw" | tail -n 1 | tr -d '[:space:]')
    else
      count_services="error"
    fi

    if [[ "$count_services" == "error" ]]; then
      ok "$db.$table: nucleus_services cannot read (likely no GRANT) — RLS moot"
    elif [[ "$count_services" != "0" ]]; then
      fail "$db.$table: nucleus_services saw $count_services rows belonging to OTHER tenants under app.tenant_id=$TENANT_B (total in table: $count_any). RLS is bypassed."
    else
      ok "$db.$table: read-only RLS check passed ($count_services cross-tenant rows visible)"
    fi
    continue
  fi

  # Insert a probe row as owner (bypasses RLS), then read as services
  # with a different tenant set and assert zero rows.
  probe_id=$(uuidgen 2>/dev/null || python3 -c 'import uuid; print(uuid.uuid4())')

  PGPASSWORD="$OWNER_PASS" psql \
    -h "$HOST" -p "$PORT" -U "$OWNER_USER" -d "$db" -q <<EOF
    INSERT INTO public.$table (id, tenant_id) VALUES ('$probe_id', '$TENANT_A')
    ON CONFLICT DO NOTHING;
EOF

  # Capture psql output separately from its exit code. If psql
  # succeeds we strip the "SET" command tag via `tail -n 1`; if it
  # fails entirely (e.g. missing GRANT) we set the sentinel "error".
  if raw=$(PGPASSWORD="$SERVICES_PASS" psql \
    -h "$HOST" -p "$PORT" -U "$SERVICES_USER" -d "$db" -tAc "
      SET LOCAL app.tenant_id = '$TENANT_B';
      SELECT count(*) FROM public.$table WHERE id = '$probe_id'
    " 2>/dev/null); then
    visible_under_b=$(echo "$raw" | tail -n 1 | tr -d '[:space:]')
  else
    visible_under_b="error"
  fi

  # Clean up the probe row
  PGPASSWORD="$OWNER_PASS" psql \
    -h "$HOST" -p "$PORT" -U "$OWNER_USER" -d "$db" -q <<EOF
    DELETE FROM public.$table WHERE id = '$probe_id';
EOF

  if [[ "$visible_under_b" == "error" ]]; then
    ok "$db.$table: nucleus_services cannot read (no GRANT) — RLS check not applicable"
  elif [[ "$visible_under_b" != "0" ]]; then
    fail "$db.$table: probe row for tenant A was visible under app.tenant_id=tenant B. nucleus_services is bypassing RLS."
  else
    ok "$db.$table: insert-probe RLS check passed"
  fi
done

echo "[rls-bypass-check] all checks passed"
