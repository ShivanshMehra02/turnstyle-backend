# Schema conventions

## ORMs in play
| Service | ORM | Migration tool | RLS source of truth |
|---|---|---|---|
| box-office | Drizzle 0.45+ | drizzle-kit 0.30+ | inline `pgPolicy()` in schema |
| support-core | Drizzle 0.45+ | drizzle-kit 0.30+ | inline `pgPolicy()` in schema |
| payment-gateway | Drizzle 0.45+ | drizzle-kit 0.30+ | inline `pgPolicy()` (vendor — owner+services only) |
| identity-core | Sequelize 6 + sequelize-typescript | sequelize-cli (per-table JS migrations) | `src/lib/rls.js` helpers called from each migration |
| fulfillment-core | Sequelize 6 + sequelize-typescript | sequelize-cli | same — `src/lib/rls.js` |
| auth-gateway | Sequelize 6 + sequelize-typescript | sequelize-cli (per-table JS migrations) | **none — on purpose**, see callout below |
| scanner-ingest | SQLAlchemy 2.x typed | alembic | `app/sql/rls.py` helpers called from alembic versions |

> **auth-gateway is the only service in the platform with no RLS.**
> This is on purpose. It is the Cognito stand-in: tenant-agnostic by
> design, knows nothing about memberships, and lives in its own
> private database (`auth_gateway`) with its own roles
> (`auth_gateway_owner` / `auth_gateway_app`). Tenant isolation
> happens one layer down in identity-core. Reaching for an
> `applyTenantPolicies` call inside auth-gateway means you are
> solving the wrong problem in the wrong service. Full argument:
> `05-auth-identity-seam.md`.

## The three RLS templates
There are exactly three templates in the system. Every service emits the
same SQL — the helpers in `_rls.ts` / `rls.js` / `rls.py` are
intentionally identical line-for-line.

### `tenantPolicies(table)` — for tables with a `tenant_id` column
```sql
ALTER TABLE "<t>" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "<t>_owner_access" ON "<t>"
  AS PERMISSIVE FOR ALL TO nucleus_owner
  USING (true) WITH CHECK (true);

CREATE POLICY "<t>_authenticated_access" ON "<t>"
  AS PERMISSIVE FOR ALL TO authenticated
  USING (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())))
  WITH CHECK (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())));

CREATE POLICY "<t>_system_access" ON "<t>"
  AS PERMISSIVE FOR ALL TO nucleus_services
  USING (tenant_id = auth.get_tenant_id())
  WITH CHECK (tenant_id = auth.get_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "<t>" TO authenticated, nucleus_services;
```

### `vendorBoundaryPolicies(table)` / `applyVendorPolicies(table)`
For tables with **no `tenant_id`**: global projections (buyers, venues),
service-only metadata (api_keys, tenant_sync_jobs), or the entire
payment-gateway service.

```sql
ALTER TABLE "<t>" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "<t>_owner_access" ON "<t>"
  AS PERMISSIVE FOR ALL TO nucleus_owner
  USING (true) WITH CHECK (true);

CREATE POLICY "<t>_system_access" ON "<t>"
  AS PERMISSIVE FOR ALL TO nucleus_services
  USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON "<t>" TO nucleus_services;
```

There is **no `authenticated` policy** on vendor tables. End-user
requests can never read these tables directly — they go through a
service.

### `dropTablePolicies(table)`
Inverse, used by `down()` migrations. Drops the three policies and
disables RLS.

## Conventions every table follows
- `id uuid primary key` (UUIDv4 unless mirrored from another service).
- `tenant_id uuid not null references tenants(id)` for tenant-scoped tables.
- `created_at`, `updated_at` timestamps with `NOW()` defaults. Drizzle:
  `defaultNow().notNull()`. Sequelize: `Sequelize.literal('NOW()')`.
- `version bigint default 0` on every aggregate root. Used by the state
  sync chain — receivers ignore stale versions.
- Indexes on every FK and on every `status` column we filter by.
- `snake_case` column names everywhere (Drizzle uses `snakeCase` mapping,
  Sequelize uses `underscored: true`, SQLAlchemy mapped_column names).

## Mirror columns vs FKs
A column that mirrors another service's id (e.g. fulfillment-core's
`event_inventory.id` mirrors box-office's `events.id`) is **not** a
foreign key. It's a UUID with no `references` clause. Cross-service
referential integrity is the saga's job, not the database's.

Within a service, FKs are real and enforced.

## Bigint and JS
Drizzle and Sequelize both return `bigint` columns as JS `string` by
default (Sequelize) or `number` (Drizzle). The `version` column is the
one we read often — when comparing across services, cast to string in
the gRPC contract and let each side parse.

## drizzle-kit generate gotchas (already resolved, here for posterity)
- `meta/_journal.json` must be seeded with
  `{"version":"7","dialect":"postgresql","entries":[]}` before the
  first generate, otherwise drizzle-kit ENOENTs.
- Don't put `.gitkeep` in `meta/` — drizzle-kit tries to parse it as a
  snapshot. Use `.gitkeep` in `migrations/` instead.
- drizzle-zod 0.7.1 is a hard dep of drizzle-kit when schemas use it.

## sequelize-cli gotchas (already resolved)
- sequelize-cli auto-discovers **every** `.js` file in `src/migrations/`
  as a migration. Helper files MUST live elsewhere (we put them in
  `src/lib/rls.js`) and migrations `require('../lib/rls')`.
- The umzug migration table is `SequelizeMeta`. Don't rename it.
