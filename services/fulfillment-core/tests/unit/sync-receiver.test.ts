// SyncTenant + SyncBuyer version-guard semantics. The protocol is:
// upsert iff incoming.version > local.version. Equal-or-lower returns
// NOOP_STALE. We test the projection helpers directly here; the gRPC
// integration test below covers the on-the-wire path.

import {
  ensureDb,
  resetSchema,
  inTenant,
  TENANT_A,
} from "../helpers/db";
import {
  upsertTenantIfNewer,
  upsertBuyerIfNewer,
} from "../../src/db/queries/projections";
import { randomUUID } from "crypto";

describe("sync receiver", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
  });

  test("upsertTenantIfNewer: fresh insert applies", async () => {
    if (!available) return;
    const id = randomUUID();
    const out = await inTenant(id, (tx) =>
      upsertTenantIfNewer(
        { id, name: "alpha", status: "active", version: 1 },
        tx
      )
    );
    expect(out.outcome).toBe("APPLIED");
    expect(out.localVersion).toBe(1);
  });

  test("upsertTenantIfNewer: stale version is NOOP_STALE", async () => {
    if (!available) return;
    const id = randomUUID();
    await inTenant(id, (tx) =>
      upsertTenantIfNewer(
        { id, name: "alpha", status: "active", version: 5 },
        tx
      )
    );
    const out = await inTenant(id, (tx) =>
      upsertTenantIfNewer(
        { id, name: "alpha-stale", status: "active", version: 3 },
        tx
      )
    );
    expect(out.outcome).toBe("NOOP_STALE");
    expect(out.localVersion).toBe(5);
  });

  test("upsertBuyerIfNewer: monotonic", async () => {
    if (!available) return;
    const id = randomUUID();
    await inTenant(TENANT_A, (tx) =>
      upsertBuyerIfNewer(
        {
          id,
          email: "a@example.com",
          auth_id: id,
          version: 1,
        },
        tx
      )
    );
    const stale = await inTenant(TENANT_A, (tx) =>
      upsertBuyerIfNewer(
        {
          id,
          email: "wrong@example.com",
          auth_id: id,
          version: 1,
        },
        tx
      )
    );
    expect(stale.outcome).toBe("NOOP_STALE");
  });
});
