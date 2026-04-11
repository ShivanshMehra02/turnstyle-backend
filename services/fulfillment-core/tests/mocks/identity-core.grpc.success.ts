// Inbound push simulator: pretends to be identity-core calling our
// TenantSyncService receiver. fulfillment-core is the RECEIVER on this
// wire — we don't have an outbound identity-core client to mock —
// so the "mock counterparty" is a small helper that connects a real
// `TenantSyncService` client at our test server and exposes
// happy-path push helpers (`pushTenant`, `pushBuyer`).
//
// Tests use this to drive the version-guarded receive path through
// the actual gRPC wire (not via direct service-impl invocation),
// matching the post-bootstrap shared preamble's wire-level testing
// rule: "Do not mock the client class — mock at the wire so the
// serialization, idempotency-key handling, and error-code mapping
// are all under test."

import * as grpc from "@grpc/grpc-js";
import { TenantSyncService } from "../../src/grpc/proto-loader";

export interface IdentityPushHelper {
  client: any;
  port: number;
  pushTenant(input: TenantPushInput): Promise<any>;
  pushBuyer(input: BuyerPushInput): Promise<any>;
  stop(): Promise<void>;
}

export interface TenantPushInput {
  tenant_id: string;
  version: number;
  display_name?: string;
  status?: string;
}
export interface BuyerPushInput {
  buyer_id: string;
  tenant_id: string;
  version: number;
  email?: string;
  display_name?: string;
}

/**
 * Build a happy-path push helper pointed at fulfillment-core's
 * TenantSyncService at the given port. Always acks via the real wire,
 * does NOT inject any failure shape — see the failure helper for
 * stale-version / parent-missing exercises.
 */
export async function startIdentityPushSuccess(
  receiverPort: number
): Promise<IdentityPushHelper> {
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
    async pushTenant(input) {
      return call("syncTenant", {
        ctx: { tenant_id: input.tenant_id },
        tenant: {
          tenant_id: input.tenant_id,
          version: input.version,
          display_name: input.display_name ?? "Test Tenant",
          status: input.status ?? "active",
        },
      });
    },
    async pushBuyer(input) {
      return call("syncBuyer", {
        ctx: { tenant_id: input.tenant_id },
        buyer: {
          buyer_id: input.buyer_id,
          version: input.version,
          email: input.email ?? "buyer@example.test",
          display_name: input.display_name ?? "Test Buyer",
        },
      });
    },
    async stop() {
      client.close();
    },
  };
}
