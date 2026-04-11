// Wrapper for filing support tickets when the saga ends up in a state
// that requires a human (PAYMENT_STUCK, REFUND_FAILURE, MANUAL_REVIEW).
//
// We deliberately keep this surface tiny — box-office only files
// tickets, never reads or assigns them.

import * as grpc from "@grpc/grpc-js";
import { supportPkg, getService } from "../utils/proto-loader";
import type { RequestContext } from "../utils/context";

const SupportClient = getService(supportPkg, "turnstyle.support.v1.SupportService");

export type TicketCategory =
  | "MANUAL_REVIEW"
  | "PAYMENT_STUCK"
  | "REFUND_FAILURE"
  | "DATA_CORRECTION";

export type TicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export interface FileTicketResp {
  ticket: { ticket_id: string; status: string; version: number };
  was_already_filed: boolean;
}

export class SupportClientWrapper {
  private client: any;
  constructor(target: string) {
    this.client = new SupportClient(target, grpc.credentials.createInsecure());
  }

  fileTicket(
    ctx: RequestContext,
    args: {
      category: TicketCategory;
      priority: TicketPriority;
      subject: string;
      description: string;
      subjectRef: string;
    },
  ): Promise<FileTicketResp> {
    return new Promise((resolve, reject) => {
      this.client.FileTicket(
        {
          ctx,
          category: args.category,
          priority: args.priority,
          subject: args.subject,
          description: args.description,
          subject_ref: args.subjectRef,
        },
        (err: grpc.ServiceError | null, resp: FileTicketResp) => {
          if (err) reject(err);
          else resolve(resp);
        },
      );
    });
  }

  close(): void {
    this.client.close();
  }
}
