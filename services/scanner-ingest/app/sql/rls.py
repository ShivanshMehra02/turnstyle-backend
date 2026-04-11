"""Shared RLS helpers for scanner-ingest alembic migrations.

Mirrors the SQL emitted by:
- Drizzle services (box-office, support-core, payment-gateway) via inline pgPolicy
- Sequelize services (identity-core, fulfillment-core) via src/lib/rls.js

The three-policy template:
  1. nucleus_owner       — full bypass (USING (true))
  2. authenticated       — tenant_id ∈ auth.user_tenant_ids(auth.get_user_id())
  3. nucleus_services    — tenant_id = auth.get_tenant_id()

Vendor-boundary tables (no tenant_id, e.g. devices that span tenants
not, but see Buyer which IS global) get just owner + services.
"""

from __future__ import annotations

from alembic import op


def apply_tenant_policies(table: str) -> None:
    """Three PERMISSIVE policies (owner / authenticated / services) plus
    a RESTRICTIVE policy that enforces ``tenant_id = GUC`` whenever the
    effective role is ``nucleus_services``.

    Why the RESTRICTIVE policy is load-bearing: shared infra grants
    ``nucleus_services`` membership in ``nucleus_owner`` (so identity-
    core's ``withOwnerTxn`` can ``SET ROLE``). Postgres role inheritance
    means policies bound to ``nucleus_owner`` ALSO apply when the
    current role is ``nucleus_services`` — and the owner policy uses
    ``USING (true)`` for full bypass. PERMISSIVE policies are OR'd, so
    the effective predicate for nucleus_services becomes
    ``true OR tenant_id=GUC`` → ``true``, silently disabling RLS for
    every cross-tenant query. The RESTRICTIVE clause is AND'd on top of
    the PERMISSIVE OR-set, so the final predicate becomes
    ``(true OR tenant_id=GUC) AND tenant_id=GUC`` → ``tenant_id=GUC``.

    Without this, ``tests/integration/test_rls.py`` (and any production
    cross-tenant query bug) would silently leak rows. Removing this is
    a security regression — verify with that test before doing so.
    """
    op.execute(
        f"""
        ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY;
        ALTER TABLE "{table}" FORCE ROW LEVEL SECURITY;

        CREATE POLICY "{table}_owner_access" ON "{table}"
          AS PERMISSIVE FOR ALL TO nucleus_owner
          USING (true) WITH CHECK (true);

        CREATE POLICY "{table}_authenticated_access" ON "{table}"
          AS PERMISSIVE FOR ALL TO authenticated
          USING (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())))
          WITH CHECK (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())));

        CREATE POLICY "{table}_system_access" ON "{table}"
          AS PERMISSIVE FOR ALL TO nucleus_services
          USING (tenant_id = auth.get_tenant_id())
          WITH CHECK (tenant_id = auth.get_tenant_id());

        CREATE POLICY "{table}_system_restrict" ON "{table}"
          AS RESTRICTIVE FOR ALL TO nucleus_services
          USING (tenant_id = auth.get_tenant_id())
          WITH CHECK (tenant_id = auth.get_tenant_id());

        GRANT SELECT, INSERT, UPDATE, DELETE ON "{table}" TO authenticated, nucleus_services;
        """
    )


def apply_vendor_policies(table: str) -> None:
    op.execute(
        f"""
        ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY;

        CREATE POLICY "{table}_owner_access" ON "{table}"
          AS PERMISSIVE FOR ALL TO nucleus_owner
          USING (true) WITH CHECK (true);

        CREATE POLICY "{table}_system_access" ON "{table}"
          AS PERMISSIVE FOR ALL TO nucleus_services
          USING (true) WITH CHECK (true);

        GRANT SELECT, INSERT, UPDATE, DELETE ON "{table}" TO nucleus_services;
        """
    )


def drop_table_policies(table: str) -> None:
    op.execute(
        f"""
        DROP POLICY IF EXISTS "{table}_owner_access" ON "{table}";
        DROP POLICY IF EXISTS "{table}_authenticated_access" ON "{table}";
        DROP POLICY IF EXISTS "{table}_system_access" ON "{table}";
        DROP POLICY IF EXISTS "{table}_system_restrict" ON "{table}";
        ALTER TABLE "{table}" DISABLE ROW LEVEL SECURITY;
        """
    )
