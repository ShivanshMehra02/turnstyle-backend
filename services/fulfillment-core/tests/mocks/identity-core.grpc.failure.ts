// Inbound push simulator — failure variant. Drives the receiver into
// the version-guard / malformed-payload paths so we can assert that
// fulfillment-core handles identity-core misbehaviour gracefully:
//
//   - stale-version push -> NOOP_STALE ack, local row unchanged
//   - missing required field -> graceful error (no crash)
//   - retry-with-stale -> service does not crash on the second receive
//
// Same wire-level rule as the success helper — no class mocking, real
// dynamic client over a real socket.

import * as grpc from "@grpc/grpc-js";
import { TenantSyncService } from "../../src/grpc/proto-loader";

export interface IdentityPushFailureHelper {
  client: any;
  port: number;
  pushStaleTenant(tenantId: string, staleVersion: number): Promise<any>;
  pushMalformedTenant(): Promise<any>;
  retryWithStale(tenantId: string, version: number): Promise<any[]>;
  stop(): Promise<void>;
}

export async function startIdentityPushFailure(
  receiverPort: number
): Promise<IdentityPushFailureHelper> {
  const client = new TenantSyncService(
    `127.0.0.1:${receiverPort}`,
    grpc.credentials.createInsecure()
  );

  function call(method: string, payload: object): Promise<any> {
    return new Promise((resolve, reject) => {
      client[method](payload, (err: Error | null, res: any) => {
        if (err) return reject(err);
        resolve(res);
      });
    });
  }

  return {
    client,
    port: receiverPort,

    /** Send a tenant sync at a version <= local — receiver should NOOP. */
    async pushStaleTenant(tenantId, staleVersion) {
      return call("syncTenant", {
        ctx: { tenant_id: tenantId },
        tenant: {
          tenant_id: tenantId,
          version: staleVersion,
          display_name: "Stale Update Should Be Ignored",
          status: "active",
        },
      });
    },

    /** Send a payload with missing required fields. */
    async pushMalformedTenant() {
      return call("syncTenant", {
        ctx: {},
        tenant: { version: 1 }, // tenant_id deliberately omitted
      });
    },

    /**
     * Simulate identity-core retrying a push that's already been
     * applied (so the receiver sees the same version twice). Asserts
     * the receiver does not crash and returns NOOP on the second send.
     */
    async retryWithStale(tenantId, version) {
      const first = await call("syncTenant", {
        ctx: { tenant_id: tenantId },
        tenant: {
          tenant_id: tenantId,
          version,
          display_name: "First",
          status: "active",
        },
      });
      const second = await call("syncTenant", {
        ctx: { tenant_id: tenantId },
        tenant: {
          tenant_id: tenantId,
          version,
          display_name: "Retry",
          status: "active",
        },
      });
      return [first, second];
    },

    async stop() {
      client.close();
    },
  };
}
