# JWT and Tenant-ID Contract

Every service in Turnstyle authenticates callers via JWTs issued by
auth-gateway. This document specifies how each JWT kind carries identity
and tenant context, and how each service resolves them.

## JWT kinds

### Buyer JWT

| Field | Value |
|-------|-------|
| `sub` | auth_id (UUID issued by identity-core for auth-gateway) |
| `custom:user_kind` | `"buyer"` |
| `tenant_id` | **Not present.** Buyers are platform-global. |

Tenant context: `X-Tenant-Id` request header (required for tenant-scoped operations).

Buyer-id resolution: `SELECT id FROM buyers WHERE auth_id = <sub>`.

### Staff JWT

| Field | Value |
|-------|-------|
| `sub` | user_id (identity-core's user UUID) |
| `custom:user_kind` | `"staff"` |
| `cognito:groups` | `["tenant:<uuid>", "tenant:<uuid>:admin", "platform-admin"]` |

Tenant context: extracted from `cognito:groups` entries matching `tenant:<uuid>`. The `X-Tenant-Id` header is accepted as a supplement/override for single-tenant operations.

### Dev-admin bearer

A magic string from `DEV_ADMIN_BEARER` env var. Treated as staff with `platform-admin` group. Only valid when `NODE_ENV !== "production"`.

## Per-service resolution

| Service | JWT kind | tenant_id source | actor_id source |
|---------|----------|-----------------|-----------------|
| auth-gateway | N/A (issues tokens) | N/A | N/A |
| identity-core | Both | Header or route param | `sub` (user_id) |
| box-office | Buyer | `X-Tenant-Id` header | buyer_id (resolved from auth_id) |
| fulfillment-core | N/A (gRPC only) | `RequestContext.tenant_id` | `RequestContext.actor_id` |
| support-core | Staff | `X-Tenant-Id` header | `sub` (user_id) |
| scanner-ingest | Staff only | `cognito:groups` | `sub` (user_id) |
| payment-gateway | N/A (vendor boundary) | Account-scoped | N/A |

## Security rules

1. Never return raw JWT verification errors to callers.
2. Never read tenant_id from user-supplied JSON body.
3. Never skip JWKS verification except in `NODE_ENV=test`.
4. RLS is the enforcement layer — middleware is convenience, not security.
