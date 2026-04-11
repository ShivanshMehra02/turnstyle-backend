# auth-gateway

**Vendor boundary. Treat as a third-party service.** This service is the Turnstyle stand-in for AWS Cognito. In a real deployment it would be replaced by actual Cognito with four config-value changes. No interview round asks candidates to read or modify this service's code.

## Responsibilities

* Issue JWTs on sign-in, serve the JWKS endpoint, manage credential state (sign in, refresh, sign out, password reset — only a subset implemented).
* Tokens are byte-compatible with the Cognito shape: `iss`, `aud`, `sub`, `token_use`, `cognito:groups`, `cognito:user_kind`. Every downstream service verifies with `aws-jwt-verify` pointed at this service's JWKS URL.
* Expose an HMAC-authenticated internal admin API so identity-core can provision and mutate credential rows.

## Why this is separate from `identity-core`

Auth (token mint, JWKS, credentials) is plumbing nobody learns from. Identity (tenants, memberships, buyers, the state-sync protocol) is where the architecture lives. Bundling them muddies the blast radius and turns the identity service into "also the thing Cognito does". Keeping them separate lets us draw a clean vendor line: `auth-gateway` is the part you would replace with a managed service in production.

## Stack

**Node.js + TypeScript, Express, Sequelize 6 + sequelize-typescript + sequelize-cli**, `jose` for JWT signing, `argon2` for password hashing. Same shape as identity-core and fulfillment-core — earlier revisions of this service used hand-written DDL and the bare `pg` driver to dramatize the vendor boundary, but the boundary lives at the *database* level, not the ORM level, so the divergence stopped paying for itself.

REST only. No gRPC. No proto files. No RLS, no `tenant_id` columns anywhere — see "Why no RLS" below.

Tests: **Jest**.

## Database setup

Auth-gateway connects to its own private Postgres database (`auth_gateway` by convention) via `AUTH_DATABASE_URL`. Standard Sequelize migration commands:

```sh
npm run db:migrate            # apply all pending migrations
npm run db:migrate:status     # list pending vs applied
npm run db:migrate:undo       # roll back last migration
```

Migrations are NOT auto-run on boot. Run them explicitly the way every other Sequelize service in the platform does.

### Vendor boundary at the database layer

The `auth-gateway` database lives in the same Postgres cluster as the rest of the platform but is otherwise sealed:

- **Different database** from identity-core / box-office / support-core / fulfillment-core / payment-gateway. The `EXPECTED_DATABASE_NAME` env var (default `auth_gateway`) is asserted on boot — the service refuses to start if `current_database()` returns anything else. See `src/lib/db-guard.ts` for why.
- **Two roles**: `auth_gateway_owner` runs migrations, `auth_gateway_app` is the runtime principal. Neither role exists in the other services' database, and neither service has credentials for the auth-gateway database.
- **Not a participant in `docs/architecture/DB_SETUP.md`.** Auth-gateway owns its database end-to-end and shares nothing with the rest of the platform but the cluster.

This is the boundary that holds the "swap for real Cognito with four config changes" property. The four config changes are: `AUTH_DATABASE_URL` (gone), `JWT_PRIVATE_KEY_PEM` (gone), the JWKS URL pointed at by every downstream service, and the `AUTH_GATEWAY_URL` env on identity-core. Everything else is private.

### Why no RLS

auth-gateway is the platform's only RLS-free service. It is tenant-agnostic by design — it stores credential state, nothing more, and has no notion of which tenants a user can act on. That question is identity-core's job, answered via the `memberships` table and the `auth.user_tenant_ids()` helper.

If you find yourself reaching for an `applyTenantPolicies` helper in this service, you are solving the wrong problem in the wrong service. Reread `docs/context/05-auth-identity-seam.md`.

## Identity seam (internal admin API)

identity-core provisions and mutates credential rows by calling `/_internal/admin/*` over HTTP, signed with a shared HMAC secret. Endpoints:

| Method | Path | Purpose |
|---|---|---|
| POST | `/_internal/admin/users` | Create user (idempotent on `sub`). 201 / 200 / 409 depending on body match. |
| PATCH | `/_internal/admin/users/:sub` | Patch attributes (`status`, `groups`, `email_verified`, `kind`, `email`). |
| POST | `/_internal/admin/users/:sub/password` | Admin password reset; revokes all sessions. |
| POST | `/_internal/admin/users/:sub/disable` | Disable user; revokes all sessions. |
| POST | `/_internal/admin/users/:sub/enable` | Re-enable user. |
| DELETE | `/_internal/admin/users/:sub` | Hard delete; cascades to sessions. |

Auth header format: `X-Turnstyle-Auth: {timestamp}.{hmac_sha256_hex(timestamp + '.' + raw_body, INTERNAL_ADMIN_HMAC_SECRET)}`. 60-second skew window. Full contract and rationale in `docs/context/05-auth-identity-seam.md`.

The dependency direction is one-way: identity-core → auth-gateway. auth-gateway never calls identity-core. Reversing this collapses the boundary.

## Interview rules

Do not ask candidates to read, modify, or debug this service. It exists so the other services have a realistic JWT verification path and a realistic provisioning seam, not as a teaching artifact.
