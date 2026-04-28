// Thin typed wrapper around the FulfillmentService client. Every call
// takes an outbound RequestContext and returns the unwrapped response.
// Errors are propagated as plain Errors with `.code` (grpc status) so
// the saga can pattern-match retryable vs terminal.
//
// Idempotency keys are SUPPLIED BY THE CALLER (the saga orchestrator).
// This wrapper does not invent them. See docs/architecture/IDEMPOTENCY.md.

import * as grpc from "@grpc/grpc-js";
import { fulfillmentPkg, getService } from "../utils/proto-loader";
import type { RequestContext } from "../utils/context";

const FulfillmentClient = getService(
  fulfillmentPkg,
  "turnstyle.fulfillment.v1.FulfillmentService",
);

export interface HoldItem {
  tier_id: string;
  seats?: { seat_ids: string[] };
  ga?: { quantity: number };
}

export interface ReserveHoldsResp {
  hold_ids: string[];
  expires_at: { seconds: number; nanos: number };
  was_already_reserved: boolean;
}

export interface UpsertEventInventoryResp {
  was_already_applied: boolean;
  version: number;
}

export interface ApplyEventRescheduleResp {
  applied: boolean;
  version: number;
  tickets_revoked_invalid_seats: number;
}

export interface ConfirmHoldsResp {
  confirmation_id: string;
  was_already_confirmed: boolean;
}

export interface IssueTicketsResp {
  tickets: Array<{
    ticket_id: string;
    order_id: string;
    event_id: string;
    tier_id: string;
    seat_id: string;
    status: string;
    redemption_token: string;
    version: number;
  }>;
  was_already_issued: boolean;
}

export interface ReleaseHoldsResp {
  released_count: number;
  was_already_released: boolean;
}

export interface RevokeTicketsResp {
  revoked_count: number;
  was_already_revoked: boolean;
}

export interface ListTicketsForOrderResp {
  tickets: Array<{
    ticket_id: string;
    order_id: string;
    event_id: string;
    tier_id: string;
    seat_id: string;
    status: string;
    redemption_token: string;
    version: number;
  }>;
}

export interface ListAvailableSeatsResp {
  seats: Array<{
    seat_id: string;
    section_id: string;
    seat_label: string;
    tier_id: string;
  }>;
}

function call<T>(client: any, method: string, payload: object): Promise<T> {
  return new Promise((resolve, reject) => {
    client[method](payload, (err: grpc.ServiceError | null, resp: T) => {
      if (err) reject(err);
      else resolve(resp);
    });
  });
}

export class FulfillmentClientWrapper {
  private client: any;

  constructor(target: string) {
    this.client = new FulfillmentClient(target, grpc.credentials.createInsecure());
  }

  async reserveHolds(
    ctx: RequestContext,
    args: { orderId: string; eventId: string; items: HoldItem[]; ttlSeconds: number },
  ): Promise<ReserveHoldsResp> {
    return call(this.client, "ReserveHolds", {
      ctx,
      order_id: args.orderId,
      event_id: args.eventId,
      items: args.items,
      ttl_seconds: args.ttlSeconds,
    });
  }

  async upsertEventInventory(
    ctx: RequestContext,
    args: {
      eventId: string;
      venueId: string;
      version: number;
      startsAt?: Date;
      endsAt?: Date;
      tiers: Array<{
        tier_id: string;
        display_name: string;
        reserved?: { section_ids: string[] };
        general_admission?: { capacity: number };
      }>;
    },
  ): Promise<UpsertEventInventoryResp> {
    const payload: Record<string, unknown> = {
      ctx,
      event_id: args.eventId,
      venue_id: args.venueId,
      version: args.version,
      tiers: args.tiers,
    };
    const toTs = (d: Date) => {
      const ms = d.getTime();
      return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1e6 };
    };
    if (args.startsAt) payload.starts_at = toTs(args.startsAt);
    if (args.endsAt) payload.ends_at = toTs(args.endsAt);
    return call(this.client, "UpsertEventInventory", payload);
  }

  async applyEventReschedule(
    ctx: RequestContext,
    args: {
      eventId: string;
      startsAt: Date;
      endsAt: Date;
      venueId: string;
      inventoryVersion: number;
      allowedSectionIds: string[];
    },
  ): Promise<ApplyEventRescheduleResp> {
    const ms = (d: Date) => {
      const t = d.getTime();
      return { seconds: Math.floor(t / 1000), nanos: (t % 1000) * 1e6 };
    };
    return call(this.client, "ApplyEventReschedule", {
      ctx,
      event_id: args.eventId,
      starts_at: ms(args.startsAt),
      ends_at: ms(args.endsAt),
      venue_id: args.venueId,
      inventory_version: args.inventoryVersion,
      allowed_section_ids: args.allowedSectionIds,
    });
  }

  async releaseHolds(
    ctx: RequestContext,
    args: { orderId: string; holdIds?: string[] },
  ): Promise<ReleaseHoldsResp> {
    return call(this.client, "ReleaseHolds", {
      ctx,
      order_id: args.orderId,
      hold_ids: args.holdIds ?? [],
    });
  }

  async confirmHolds(ctx: RequestContext, orderId: string): Promise<ConfirmHoldsResp> {
    return call(this.client, "ConfirmHolds", { ctx, order_id: orderId });
  }

  async issueTickets(
    ctx: RequestContext,
    args: { orderId: string; ticketPayload?: Record<string, unknown> },
  ): Promise<IssueTicketsResp> {
    return call(this.client, "IssueTickets", {
      ctx,
      order_id: args.orderId,
      ticket_payload: args.ticketPayload ?? {},
    });
  }

  async revokeTickets(
    ctx: RequestContext,
    args: { orderId: string; ticketIds?: string[]; reason: string },
  ): Promise<RevokeTicketsResp> {
    return call(this.client, "RevokeTickets", {
      ctx,
      order_id: args.orderId,
      ticket_ids: args.ticketIds ?? [],
      reason: args.reason,
    });
  }

  async listTicketsForOrder(
    ctx: RequestContext,
    orderId: string,
  ): Promise<ListTicketsForOrderResp> {
    return call(this.client, "ListTicketsForOrder", { ctx, order_id: orderId });
  }

  async listAvailableSeats(
    ctx: RequestContext,
    args: { eventId: string; tierId?: string; limit?: number },
  ): Promise<ListAvailableSeatsResp> {
    return call(this.client, "ListAvailableSeats", {
      ctx,
      event_id: args.eventId,
      tier_id: args.tierId ?? "",
      limit: args.limit ?? 200,
    });
  }

  close(): void {
    this.client.close();
  }
}
