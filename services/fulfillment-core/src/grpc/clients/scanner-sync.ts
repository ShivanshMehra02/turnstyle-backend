import * as grpc from "@grpc/grpc-js";
import env from "../../config/env";
import { syncProto } from "../proto-loader";
import Ticket from "../../models/ticket.model";
import EventInventory from "../../models/event-inventory.model";

const SyncServiceClient = (syncProto as any).turnstyle.sync.v1.TenantSyncService;

let client: any | null = null;

function getClient() {
  if (client) return client;
  client = new SyncServiceClient(
    env.SCANNER_INGEST_GRPC_URL,
    grpc.credentials.createInsecure()
  );
  return client;
}

function toTimestamp(d?: Date | null) {
  if (!d) return null;
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
}

function ticketVersion(ticket: Ticket): number {
  const updatedAt = ticket.get("updatedAt") as Date | undefined;
  const createdAt = ticket.get("createdAt") as Date | undefined;
  return Number((updatedAt ?? createdAt ?? new Date()).getTime());
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function syncScannerTicketProjection(
  ticket: Ticket,
  opts: { maxAttempts?: number; initialBackoffMs?: number } = {}
): Promise<void> {
  const maxAttempts = opts.maxAttempts ?? 4;
  const initialBackoffMs = opts.initialBackoffMs ?? 250;

  const inv = await EventInventory.findByPk(ticket.event_id);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await new Promise<void>((resolve, reject) => {
        getClient().SyncTicket(
          {
            ctx: {
              tenant_id: ticket.tenant_id,
              actor_id: "system:fulfillment-core",
              correlation_id: `sync-ticket:${ticket.id}:${ticketVersion(ticket)}`,
              idempotency_key: `sync-ticket:${ticket.id}:${ticketVersion(ticket)}`,
            },
            ticket: {
              ticket_id: ticket.id,
              tenant_id: ticket.tenant_id,
              event_id: ticket.event_id,
              buyer_id: ticket.buyer_id,
              scan_code_hash: ticket.scan_code_hash,
              status: ticket.status,
              version: ticketVersion(ticket),
              updated_at: toTimestamp(
                (ticket.get("updatedAt") as Date | undefined) ??
                  (ticket.get("createdAt") as Date | undefined) ??
                  new Date()
              ),
              event_starts_at: inv ? toTimestamp(inv.starts_at) : null,
              event_ends_at: inv ? toTimestamp(inv.ends_at) : null,
              event_venue_id: inv?.venue_id ?? "",
            },
          },
          (err: grpc.ServiceError | null) => {
            if (err) reject(err);
            else resolve();
          }
        );
      });
      return;
    } catch (err) {
      const code = (err as grpc.ServiceError).code;
      if (
        attempt >= maxAttempts ||
        (code !== grpc.status.UNAVAILABLE && code !== grpc.status.DEADLINE_EXCEEDED)
      ) {
        throw err;
      }
      await wait(initialBackoffMs * attempt);
    }
  }
}
