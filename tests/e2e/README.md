# tests/e2e

Cross-service end-to-end suite. Runs against the docker-compose stack
at `backend/docker-compose.yml`. No mocks, no fakes, no in-process
shortcuts — every test hits real HTTP and gRPC against the running
containers.

## Run it

From `backend/`:

```sh
make test-e2e
```

That target brings up the full stack, runs migrations, seeds the
fixtures, and then runs `vitest` from this directory. To iterate on a
single scenario:

```sh
cd backend/tests/e2e
npm install
npm test -- scenarios/order-reserved-happy.test.ts
```

## What's here

| File | What it asserts |
|---|---|
| `tenant-bootstrap.test.ts` | Sync chain reaches all 4 downstreams |
| `tenant-bootstrap-failure.test.ts` | Failure ticket + reconciler recovery |
| `order-reserved-happy.test.ts` | Reserved-seat order through to issued |
| `order-ga-happy.test.ts` | GA order decrements remaining capacity |
| `order-payment-failed.test.ts` | ReleaseHolds compensator runs |
| `order-crash-recovery.test.ts` | Saga replays after box-office crash |
| `redemption.test.ts` | Scan flips ticket to redeemed |
| `double-scan.test.ts` | Idempotent — exactly one redemption |
| `auth-seam-buyer.test.ts` | Buyer signup → signin → order |
| `auth-seam-staff.test.ts` | Staff invite → reset → admin claims |
| `cross-kind-login-refused.test.ts` | Buyer can't sign in as staff |
| `provisioning-failure-recovery.test.ts` | Commit-first rollback rule |
| `webhook-retry.test.ts` | Payment webhook retries with backoff |
| `oversell-stress.test.ts` | 20 concurrent orders, exactly 10 succeed |
| `rls-isolation.test.ts` | No cross-tenant leakage anywhere |

## Status (2026-04-08)

Every scenario is written in full but they currently FAIL because the
underlying per-service handlers are not yet implemented. The bootstrap
pass establishes the contract surface; per-service agents fill in the
handlers and these tests start going green. See
`backend/docs/context/changelog/2026-04-08-bootstrap.md` for the
known-gap list.
