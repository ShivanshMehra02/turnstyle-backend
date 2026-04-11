// Mock counterparty: box-office's `/webhooks/payment-gateway` endpoint.
//
// payment-gateway is primarily a receive-only service. Its only outbound
// network call is the signed webhook POST it makes to box-office after a
// payment intent or refund settles. Tests need to drive that POST against
// a real HTTP server (so the worker exercises real fetch + signing + retry
// behaviour) without booting the full box-office stack.
//
// The post-bootstrap shared preamble names this pattern "mock counterparty":
// every external service we call ships a success + failure variant under
// `tests/mocks/`, bound to 127.0.0.1:0, exposing the same wire surface as
// the real counterparty. payment-gateway has exactly one such counterparty,
// and this is it.
//
// Usage:
//
//   const mock = startBoxOfficeMock("success");
//   // ...point an endpoint row at mock.url, enqueueWebhook(...)
//   await mock.stop();
//
// `failure` variant defaults to 503 (the retryable failure shape). Tests
// that need a specific failure shape (4xx no-retry, or a 503/200 sequence
// for the recovery path) can override per-call via setNextStatus or
// setStatusSequence.
import { serve } from "bun";

export type BoxOfficeMockKind = "success" | "failure";

export interface ReceivedWebhook {
  headers: Record<string, string>;
  body: string;
  path: string;
}

export interface BoxOfficeMock {
  /** Bun-assigned port the mock is listening on. */
  port: number;
  /** Full URL pointing at the webhooks endpoint, ready to drop into a webhook_endpoints row. */
  url: string;
  /** Every request the mock has received, in order. */
  received: ReceivedWebhook[];
  /** Override the response status for the next request only. */
  setNextStatus(status: number): void;
  /** Replay a fixed sequence of statuses across the next N requests. After the sequence is exhausted, the mock falls back to its default. */
  setStatusSequence(sequence: number[]): void;
  /** Reset received[] and clear any pending status overrides. Default status returns to the kind default. */
  reset(): void;
  /** Shut the listener down. */
  stop(): Promise<void>;
}

export function startBoxOfficeMock(kind: BoxOfficeMockKind): BoxOfficeMock {
  const defaultStatus = kind === "success" ? 200 : 503;
  const received: ReceivedWebhook[] = [];
  let nextStatus: number | null = null;
  let sequence: number[] = [];

  const server = serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const headers: Record<string, string> = {};
      req.headers.forEach((v, k) => (headers[k] = v));
      received.push({
        headers,
        body: await req.text(),
        path: new URL(req.url).pathname,
      });
      let status: number;
      if (sequence.length > 0) {
        status = sequence.shift()!;
      } else if (nextStatus !== null) {
        status = nextStatus;
        nextStatus = null;
      } else {
        status = defaultStatus;
      }
      return new Response(status >= 200 && status < 300 ? "ok" : "fail", {
        status,
      });
    },
  });

  return {
    port: server.port!,
    url: `http://127.0.0.1:${server.port}/webhooks/payment-gateway`,
    received,
    setNextStatus(status: number) {
      nextStatus = status;
    },
    setStatusSequence(seq: number[]) {
      sequence = [...seq];
    },
    reset() {
      received.length = 0;
      nextStatus = null;
      sequence = [];
    },
    async stop() {
      server.stop();
    },
  };
}
