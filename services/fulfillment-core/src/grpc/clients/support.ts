// Thin SupportService client. Used in exactly one place: when a refund
// participant op fails in a way that needs human attention, file a
// REFUND_FAILURE ticket so an agent can pick it up.

import * as grpc from "@grpc/grpc-js";
import env from "../../config/env";
import { SupportServiceClient } from "../proto-loader";

let client: any | null = null;

function getClient() {
  if (client) return client;
  client = new SupportServiceClient(
    env.SUPPORT_CORE_GRPC_URL,
    grpc.credentials.createInsecure()
  );
  return client;
}

export interface FileRefundFailureInput {
  tenantId: string;
  actorId: string;
  correlationId: string;
  orderId: string;
  reason: string;
}

export function fileRefundFailureTicket(
  input: FileRefundFailureInput
): Promise<{ ticket_id: string }> {
  return new Promise((resolve, reject) => {
    getClient().FileTicket(
      {
        ctx: {
          tenant_id: input.tenantId,
          actor_id: input.actorId,
          correlation_id: input.correlationId,
          idempotency_key: `refund_failure:${input.orderId}:1`,
        },
        category: "REFUND_FAILURE",
        priority: "HIGH",
        subject: `Refund failure for order ${input.orderId}`,
        description: input.reason,
        subject_ref: `order:${input.orderId}`,
      },
      (err: Error | null, res: any) => {
        if (err) return reject(err);
        resolve({ ticket_id: res?.ticket?.ticket_id ?? "" });
      }
    );
  });
}
