// Build the ErrorDetail trailer payload for non-OK responses. Encoded as a
// JSON string in the 'error-detail-bin' metadata key. Clients that
// understand it can parse; clients that don't get a clean status + message.
import { Metadata } from "@grpc/grpc-js";

export interface ErrorDetail {
  code: string;
  message: string;
  field?: string;
  correlationId?: string;
}

export function buildErrorTrailer(detail: ErrorDetail): Metadata {
  const md = new Metadata();
  md.set("error-detail-bin", Buffer.from(JSON.stringify(detail), "utf8"));
  if (detail.correlationId) md.set("x-correlation-id", detail.correlationId);
  return md;
}
