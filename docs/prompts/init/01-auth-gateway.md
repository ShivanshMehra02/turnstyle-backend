# Agent prompt — auth-gateway

**Read `docs/prompts/00-shared-preamble.md` first. It contains the
rules, the reading list, and the definition of "done". This prompt
only describes what this service in particular must deliver.**

You own `services/auth-gateway/` end-to-end for this pass. Your job is
to finish the refactor to Sequelize + the internal admin API, wire
every public and internal handler with real logic (not stubs), and
ship a test suite that actually verifies the thing.

## Context specific to this service

- auth-gateway is the platform's vendor boundary. It is the stand-in
  for real AWS Cognito. In an interview, no round asks candidates to
  read or modify this service — it exists so the REAL services have
  something to verify JWTs against.
- The database is a separate Postgres database (`auth_gateway`) with
  its own owner (`auth_gateway_owner`) and runtime role
  (`auth_gateway_app`). It does NOT participate in the platform-wide
  `001-roles` / `002-schema-core` bootstrap. It has NO RLS and NO
  `tenant_id` columns anywhere. The `db-guard.ts` boot check refuses
  to start if `current_database()` is wrong.
- The public API is REST: `/sign-in`, `/refresh`, `/sign-out`,
  `/password/reset`, `/.well-known/jwks.json`, `/health`. There is
  NO `/sign-up`. All user creation goes through the internal admin
  API called by identity-core.
- The internal API is REST under `/_internal/admin`, HMAC-gated by
  `requireHmac` middleware. The wire format is documented in
  `05-auth-identity-seam.md`.
- JWTs are byte-compatible with Cognito's shape: `iss`, `aud`, `sub`,
  `token_use='access'|'id'`, `cognito:groups`, `exp`, `iat`. Tokens
  carry NO `tenant_id`. Downstream services resolve tenant context
  from the `memberships` table via RLS.
- `users.kind` is `'staff' | 'buyer'`. The public `/sign-in` endpoint
  MUST take a `kind` field and reject the login if it doesn't match
  the stored `users.kind`. This prevents cross-surface logins.

## What's already there

Models (`users`, `sessions`, `jwks_keys`), sequelize-cli migrations,
`db-guard.ts`, HMAC middleware, the route file tree, and the
`AuthGatewayClient` file on the identity-core side. The sign-in
handler, the refresh handler, the internal admin handlers, the
rate-limit layer, and the tests are either stubs or missing.

## What to build

1. **Public handlers.**
   - `POST /sign-in` — takes `{email, password, kind}`. Verifies
     `users.kind == kind`. Verifies argon2id password. On success:
     mint access+refresh JWT pair, insert `sessions` row with the
     refresh hash, return `{access_token, refresh_token, expires_in,
     token_type:'Bearer', id_token}`. On failure: increment
     `failed_attempts`, lock after N, never leak which of email/
     password/kind was wrong.
   - `POST /refresh` — takes `{refresh_token}`. Validates the hash
     is in `sessions`, not revoked, not expired. Rotates the session
     row (delete + insert new in one tx). Issues a new access+refresh
     pair with the SAME `sub`.
   - `POST /sign-out` — takes `{refresh_token}`. Sets `revoked_at`
     on the session row. Idempotent.
   - `POST /password/reset/request` — takes `{email}`. Sends a reset
     email via a pluggable mailer interface (the dev mailer just
     logs). Never leaks whether the email exists.
   - `POST /password/reset/confirm` — takes `{reset_token,
     new_password}`. Validates the token, writes the new hash, flips
     `status` from `force_password_reset` to `active`.
   - `GET /.well-known/jwks.json` — returns the public JWKs for
     every key in `jwks_keys` with `status IN ('active','previous')`.
   - `GET /health` — returns 200 iff the DB is reachable.

2. **Internal admin handlers** (all under `/_internal/admin`, all
   HMAC-gated). Implement each per the contract in
   `05-auth-identity-seam.md`:
   - `POST /users` — idempotent on `sub`. Same body → 200 + current
     state. Different body with same `sub` → 409.
   - `PATCH /users/:sub` — update `status`, `groups`, `email_verified`,
     `kind`.
   - `POST /users/:sub/password` — admin password reset.
   - `POST /users/:sub/disable` / `POST /users/:sub/enable`.
   - `DELETE /users/:sub` — cascades to sessions via FK.

3. **JWT signing.** Use `jose` (already in deps). RS256. The active
   `jwks_keys` row is the signer. Key rotation is out of scope for
   this pass but the schema supports it — when there are multiple
   rows with `status='active'`, pick the most recently created.
   Comment the invariant so the next reader knows.

4. **Argon2id password hashing.** `argon2` is in deps. Wrap it in
   `src/lib/passwords.ts` so the hash parameters are in one place.

5. **Rate limiting.** A simple in-memory rate limiter on
   `/sign-in` and `/password/reset/request` — nothing fancy. Comment
   that in prod you'd use a Redis-backed limiter.

6. **Key bootstrap.** `src/lib/keys.ts` currently has
   `bootstrapSigningKey` — ensure it reads `JWT_PRIVATE_KEY_PEM`
   from env, derives the public JWK, and inserts a row on first
   boot. Subsequent boots find the existing row and reuse it.

## Tests — REQUIRED

All of these must exist AND pass before you report done. If a test
needs a DB, it needs a real Postgres running in a Docker container
(use the root `docker-compose.yml` from the bootstrap pipeline — if
that compose file doesn't exist yet, say so in your changelog and
skip the integration/E2E tests with explicit TODO comments).

### Unit tests (`tests/unit/`)
- `hmac.test.ts` — verify the HMAC middleware accepts a valid
  signature, rejects a bad signature, rejects a skewed timestamp
  (>60s), rejects a replay inside the same window.
- `passwords.test.ts` — hash + verify round trip; reject on wrong
  password.
- `tokens.test.ts` — sign a token with the test key, verify with the
  published JWK, assert `iss`, `aud`, `sub`, `cognito:groups`,
  `token_use`, `exp`.
- `keys.test.ts` — `bootstrapSigningKey` is idempotent; reading
  existing row does not overwrite it.
- `db-guard.test.ts` — throws when `current_database()` is wrong;
  passes when it's right.

### Integration tests (`tests/integration/`)
- `sign-in-flow.test.ts` — create a user via the internal admin API,
  sign in with the right kind (200), sign in with the wrong kind
  (401 with a generic message), sign in with the wrong password
  (401), sign in after N bad attempts (423 locked).
- `refresh-flow.test.ts` — sign in, refresh, assert the OLD refresh
  token no longer works (rotation), assert the new refresh token
  does. Sign out, assert the refresh token is revoked.
- `internal-admin.test.ts` — every internal admin endpoint, both
  happy path and idempotency contract. POST /users with same sub
  + same body returns 200, same sub + different body returns 409.
  All five endpoints signed with a real HMAC (not a mock).
- `jwks.test.ts` — GET /.well-known/jwks.json returns the expected
  JWK. Verify a freshly-minted access token against the published
  JWK set using `aws-jwt-verify` (this is what downstream services
  use, so the test proves wire compatibility).
- `cross-kind-refusal.test.ts` — a `kind='buyer'` user cannot sign
  in with `kind='staff'` and vice versa.

### E2E scenarios (`tests/scenario/`)
- `e2e-buyer-provision.test.ts` — boot auth-gateway + identity-core
  against the same Postgres container (different databases). Call
  identity-core's buyer sign-up flow with a real HTTP client. Assert
  the buyer row exists in identity-core AND the credential row
  exists in auth-gateway AND the two `sub` values match. Then sign
  in via auth-gateway and assert the returned `sub` matches. This
  is the canonical cross-service test for the seam.
- `e2e-staff-invite.test.ts` — same shape, but for staff: identity-core
  creates user + memberships, auth-gateway gets a row with
  `status='force_password_reset'`, the staff user completes password
  reset, then signs in successfully with `kind='staff'`.
- `e2e-provisioning-failure.test.ts` — force the auth-gateway call
  to fail (point identity-core at a bogus URL). Assert identity-core
  commits its row with `provisioning_status='failed'`, files a
  ticket via support-core (mock or real), and does NOT roll back.
  Then bring auth-gateway back and assert the reconciler retries
  and the row flips to `provisioning_status='succeeded'`.

### Rate-limit tests
- `sign-in-ratelimit.test.ts` — N rapid failed sign-ins from the
  same IP returns 429 after the threshold.

If any of the E2E scenarios depend on identity-core handlers that
haven't been written yet, write the test anyway, mark it
`test.skip(...)` with a TODO referencing the identity-core agent's
work, and include the skip in your changelog known-gaps section.

## Done when

Everything in the shared preamble's "What done means" section is true
for this service. Specifically: `npm test` passes, the integration
tests pass against a real Postgres+Redis boot, the E2E seam scenarios
pass, the changelog entry exists at
`docs/context/changelog/YYYY-MM-DD-auth-gateway.md`.
