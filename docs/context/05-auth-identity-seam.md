# The auth-gateway / identity-core seam

This is where the vendor boundary is bolted to the rest of the
platform. Get this wrong and the boundary collapses; get it right and
auth-gateway stays a thing you could swap for real Cognito with four
config-value changes.

## Direction is locked

**identity-core → auth-gateway. Never the reverse.**

Why: auth-gateway is the Cognito stand-in. Cognito does not know about
your tenants, your memberships, or your business model. The day we
swap auth-gateway out, the new vendor will not be able to call back
into identity-core either, so the seam is designed to work without
that path. Any code that makes auth-gateway reach into identity-core
to "look up the user's tenant" deletes the boundary the rest of the
platform is built around.

The dependency direction holds for *every* operation: provisioning a
new credential, mutating one, disabling, deleting. identity-core is
always the caller.

## Transport: REST over HMAC

Not gRPC. Not mTLS. REST + a shared HMAC secret in a custom header.

- **Not gRPC**, because the proto coupling does not survive the
  Cognito swap. The day we go to real Cognito, every gRPC call site
  has to be deleted; if we use REST today, we replace the base URL
  and the auth scheme and walk away.
- **Not mTLS**, because mTLS forces certificate plumbing for what is
  essentially "two services in the same private network with a shared
  secret". HMAC is portable across deployments where mTLS is a slog.

## HMAC contract

Header:

```
X-Turnstyle-Auth: {timestamp}.{hmac_sha256_hex(timestamp + '.' + raw_body, secret)}
```

- `timestamp` is seconds since epoch as a decimal string.
- `raw_body` is the exact bytes of the request body as POSTed —
  identity-core serializes once and uses the same buffer for both
  the MAC and the HTTP body. Don't re-serialize.
- The MAC is computed over `${timestamp}.${raw_body}` (with the dot)
  so the timestamp can't be silently swapped.
- `secret` is `INTERNAL_ADMIN_HMAC_SECRET`, present in both services'
  env. Min length 32 chars (256-bit hex).
- Skew window: 60 seconds. Outside that → `NotAuthorizedException`.
- Compare in constant time (`timingSafeEqual`).

Both sides live in:

- `services/auth-gateway/src/middlewares/hmac.ts` — verifier
- `services/identity-core/src/clients/auth-gateway-client.ts` — signer

CRITICAL: the auth-gateway side captures the *raw* body via
`express.json({ verify })` in `src/app.ts`. Replacing that with a
plain `express.json()` call breaks HMAC verification silently. If
you find yourself debugging "every signature mismatches", check this
first.

## Endpoint catalog

All endpoints below are mounted under `/_internal/admin` and require
the HMAC header.

### `POST /_internal/admin/users`

Create a credential row.

```jsonc
// request
{
  "sub": "<uuid>",            // identity-core generated, used as JWT sub
  "email": "...",
  "password": "...",          // plaintext, hashed by auth-gateway
  "kind": "staff" | "buyer",
  "status": "active",         // optional, defaults to "active"
  "groups": [],               // optional, defaults to []
  "email_verified": false     // optional, defaults to false
}
```

Idempotent on `sub`:

| Pre-state | Result |
|---|---|
| no row exists | insert, **201** with `AdminUserView` |
| row exists, every supplied field matches AND password verifies | **200** with `AdminUserView` |
| row exists with different attributes or different password | **409 IdempotencyConflict** |

The "different password" check verifies the supplied plaintext against
the stored hash; identity-core can safely retry the same request body
without worrying about the hash changing under it.

### `PATCH /_internal/admin/users/:sub`

Patch any of `status`, `groups`, `email_verified`, `kind`, `email`.
Returns the current `AdminUserView`. Missing rows → 400.

### `POST /_internal/admin/users/:sub/password`

Body: `{ "password": "..." }`. Hashes the new password, clears
`failed_attempts` and `locked_until`, flips `force_password_reset`
back to `active` if needed, and **revokes every existing session**
for the sub. Returns the current `AdminUserView`.

### `POST /_internal/admin/users/:sub/disable`

Sets `status = 'disabled'`. Revokes every session. Idempotent.

### `POST /_internal/admin/users/:sub/enable`

Sets `status = 'active'`. Idempotent. Does not touch sessions.

### `DELETE /_internal/admin/users/:sub`

Hard delete. Sessions cascade via FK. Returns 204. Idempotent —
"missing then deleted" is the goal state, so we return 204 even if
the row was already gone.

### `AdminUserView` shape

```jsonc
{
  "sub": "...",
  "email": "...",
  "email_verified": true,
  "kind": "staff",
  "status": "active",
  "groups": []
}
```

Notably **no `password_hash`** and no `failed_attempts` / `locked_until`.
The credential blast radius stays inside auth-gateway.

## Password hashing lives in auth-gateway

identity-core sends *plaintext* over the HMAC-signed channel. auth-gateway
hashes it with argon2id and stores only the hash.

Why this side and not identity-core: the hash format (argon2id, the
parameters, the future migration to argon2id-2024) is auth-gateway's
concern. Doing the hashing inside auth-gateway lets us rotate the
scheme without touching every caller. The plaintext is never logged
on either side — pino's redact list covers it explicitly in both
services.

## Cross-kind login refusal

The public sign-in endpoint takes a `kind` in the request body and
refuses if it doesn't match `users.kind`. The refusal returns the
same `NotAuthorizedException` as every other failure mode (bad email,
bad password, locked, disabled), so we never enumerate accounts and
never tell the caller *which* kind a credential is.

Why this matters: a buyer storefront token must not be usable on the
staff console even with a stolen credential. The boundary between
"who can shop" and "who can run the back office" is enforced at sign-
in time on this column, before any JWT is minted. Without this check,
a leaked buyer password becomes a staff console password.

## Sign-up direction

There is **no public sign-up endpoint** on auth-gateway. Specifically:

- **Buyer storefront sign-up** → identity-core REST endpoint →
  identity-core writes `buyers` row + commits → calls
  `adminCreateUser({ kind: 'buyer' })` on auth-gateway.
- **Staff invite** → admin-ui → identity-core RPC → identity-core
  writes `users` + `memberships` rows + commits → calls
  `adminCreateUser({ kind: 'staff', status: 'force_password_reset' })`.
- **Self-service password reset** → public auth-gateway endpoint
  (not yet implemented). Reset email link points at auth-gateway's
  hosted page. identity-core is not involved.

If you find a `POST /auth/sign-up` route on auth-gateway, delete it.
It is not how this seam is supposed to work.

## Rollback rule (locked)

When identity-core provisions a new user or buyer, the order of
operations is:

1. Open a transaction in identity-core's database.
2. Insert the `users` (or `buyers`) row with
   `provisioning_status = 'pending'`.
3. **Commit.**
4. Call `authGateway.adminCreateUser(...)`.
5. On success: `UPDATE ... SET provisioning_status = 'provisioned'`.
6. On failure: `UPDATE ... SET provisioning_status = 'failed',
   provisioning_error = <message>`. Log at error level. **Do NOT
   roll back the row.** A reconciler (TODO) will retry.

We commit before the auth call, not inside the same transaction,
because the auth call is a network call to a separate database +
process and a long-lived open transaction is a worse failure mode
than a known-bad row. Rolling back after commit is harder to reason
about than leaving the row in `failed` and letting a single
reconciler own retry semantics.

The new columns on `identity-core.users` and `identity-core.buyers`
are exactly:

```sql
provisioning_status text not null default 'pending'
  -- 'pending' | 'provisioned' | 'failed'
provisioning_error text
```

Indexed on `provisioning_status` so the reconciler scan is cheap.

### Failure → ticket flow (planned, not yet implemented)

On a `failed` row, identity-core's reconciler will eventually file a
`TENANT_PROVISIONING_FAILURE` ticket against support-core, mirroring
the pattern from `tenant_sync_jobs`. That worker doesn't exist yet —
the columns and the failure path do, the retry/ticket loop is a
follow-up. Look for the `// TODO(provisioning-reconciler)` markers in
the IdentityService handlers (once those handlers exist).

## What candidates miss

- They make auth-gateway call identity-core to "look up the user's
  tenant". This is the canonical wrong move. The whole point of the
  boundary is that auth-gateway knows nothing about tenants — it
  ships the `cognito:groups` claim verbatim and lets the downstream
  services interpret it.
- They put a public `POST /auth/sign-up` on auth-gateway. The seam
  routes sign-up through identity-core; there is no public sign-up
  on auth-gateway.
- They roll back the identity-core row when the auth-gateway call
  fails. The locked rollback rule is "commit first, mark failed
  second" — see above.
- They forget the `kind` check on sign-in and end up with buyer
  tokens that the staff console will happily accept (because the JWT
  signature is valid and the token shape is identical). The `kind`
  column on `users` exists for exactly this check.
- They reach for `applyTenantPolicies` inside auth-gateway. There is
  no RLS in this service. Tenant isolation lives one layer down.
