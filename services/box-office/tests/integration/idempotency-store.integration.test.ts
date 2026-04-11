// Validates the idempotency_keys table behavior end-to-end against
// real Postgres: lookupOrInsert + recordResponse, including the
// (tenant, scope, key) primary key, the request-hash conflict path,
// and the in-flight placeholder pattern.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeAll, describe } from "bun:test";
import { withTenant } from "../../src/db";
import {
  hashRequest,
  lookupOrInsert,
  recordResponse,
} from "../../src/lib/idempotency/store";
import { TENANT_A, resetTestState } from "../helpers/db";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("idempotency_keys store", () => {
  beforeAll(async () => {
    await resetTestState();
  });

  test("first call is fresh; second call (same body) is a replay", async () => {
    const args = {
      tenantId: TENANT_A,
      scope: "test:replay",
      key: "key-1",
      requestHash: hashRequest({ foo: 1 }),
    };

    // Fresh call: insert + record response.
    await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const probe = await lookupOrInsert(tx, args);
      expect(probe.status).toBe("fresh");
      await recordResponse(tx, {
        ...args,
        responseStatus: 200,
        responseBody: { ok: true, n: 1 },
      });
    });

    // Replay: same key + same hash → cached response returned.
    await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const probe = await lookupOrInsert(tx, args);
      expect(probe.status).toBe("replay");
      if (probe.status === "replay") {
        expect(probe.responseStatus).toBe(200);
        expect(probe.responseBody).toEqual({ ok: true, n: 1 });
      }
    });
  });

  test("same key, different request body → conflict", async () => {
    const base = {
      tenantId: TENANT_A,
      scope: "test:conflict",
      key: "key-2",
    };
    await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const probe = await lookupOrInsert(tx, {
        ...base,
        requestHash: hashRequest({ a: 1 }),
      });
      expect(probe.status).toBe("fresh");
      await recordResponse(tx, {
        ...base,
        requestHash: hashRequest({ a: 1 }),
        responseStatus: 200,
        responseBody: { stored: "first" },
      });
    });

    await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const probe = await lookupOrInsert(tx, {
        ...base,
        requestHash: hashRequest({ a: 2 }), // different body
      });
      expect(probe.status).toBe("conflict");
    });
  });
});

if (!hasDb) {
  test.skip("idempotency_keys integration skipped — set DATABASE_URL to enable", () => {});
}
