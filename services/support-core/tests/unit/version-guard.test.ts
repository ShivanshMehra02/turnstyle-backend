// Version-guard semantics for upsertTenant. Hits a real DB, so this is
// closer to integration than unit, but the surface under test is small
// and self-contained.
//
// Wraps each call in `withTenantBoundSystemContext(tenantId, ...)` because
// the per-tenant WITH CHECK on `tenants` requires `app.tenant_id` to match
// the row being written. This mirrors how the SyncTenant receiver
// actually invokes upsertTenant in production — see
// src/grpc/service/tenant-sync-service.ts.
import { afterAll, describe, expect, test } from "bun:test";
import { withTenantBoundSystemContext } from "../../src/db";
import { upsertTenant } from "../../src/db/queries/tenants";
import { deleteTenantData, newTenantId } from "../helpers/db";

const tenantId = newTenantId();

afterAll(() => deleteTenantData(tenantId));

describe("upsertTenant version-guard", () => {
  test("first apply succeeds", async () => {
    const r = await withTenantBoundSystemContext(tenantId, (tx) =>
      upsertTenant(tx, { id: tenantId, name: "v1", status: "active", version: 1 }),
    );
    expect(r.applied).toBe(true);
    expect(r.currentVersion).toBe(1);
  });

  test("higher version applies", async () => {
    const r = await withTenantBoundSystemContext(tenantId, (tx) =>
      upsertTenant(tx, { id: tenantId, name: "v2", status: "active", version: 2 }),
    );
    expect(r.applied).toBe(true);
    expect(r.currentVersion).toBe(2);
  });

  test("equal version is a no-op", async () => {
    const r = await withTenantBoundSystemContext(tenantId, (tx) =>
      upsertTenant(tx, { id: tenantId, name: "v2-again", status: "active", version: 2 }),
    );
    expect(r.applied).toBe(false);
    expect(r.currentVersion).toBe(2);
  });

  test("lower version is a no-op", async () => {
    const r = await withTenantBoundSystemContext(tenantId, (tx) =>
      upsertTenant(tx, { id: tenantId, name: "stale", status: "active", version: 1 }),
    );
    expect(r.applied).toBe(false);
    expect(r.currentVersion).toBe(2);
  });
});
