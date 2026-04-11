// Barrel for the tests/mocks/ directory. Two consumers:
//
//   1. fulfillment-core's own integration tests — import the
//      identity-core push helpers (the only inbound dependency we have)
//      via `startIdentityPushHelper("success" | "failure")`.
//
//   2. box-office and scanner-ingest — import the exported
//      fulfillment-core mocks via `startFulfillmentMock("success" | "failure", overrides?)`
//      so they can run their saga / redemption code against a real
//      gRPC wire without needing the full fulfillment-core container.
//
// The shape mirrors the post-bootstrap shared preamble's mock
// counterparty convention: each helper returns `{ port, stop, ... }`
// at minimum, with success/failure variants exposing whatever extra
// surface area their wire-level role needs.

import {
  startIdentityPushSuccess,
  type IdentityPushHelper,
} from "./identity-core.grpc.success";
import {
  startIdentityPushFailure,
  type IdentityPushFailureHelper,
} from "./identity-core.grpc.failure";
import {
  startFulfillmentMockSuccess,
  type FulfillmentMockHandle as FulfillmentSuccessHandle,
} from "./fulfillment-core.grpc.success";
import {
  startFulfillmentMockFailure,
  type FulfillmentMockHandle as FulfillmentFailureHandle,
  type FulfillmentMockFailureOverrides,
} from "./fulfillment-core.grpc.failure";

export type MockKind = "success" | "failure";

/**
 * Spin up the inbound identity-core push simulator pointed at our
 * receiver port. Use "success" for happy-path push tests and "failure"
 * for stale/malformed/retry exercises.
 */
export function startIdentityPushHelper(
  kind: "success",
  receiverPort: number
): Promise<IdentityPushHelper>;
export function startIdentityPushHelper(
  kind: "failure",
  receiverPort: number
): Promise<IdentityPushFailureHelper>;
export function startIdentityPushHelper(
  kind: MockKind,
  receiverPort: number
): Promise<IdentityPushHelper | IdentityPushFailureHelper> {
  if (kind === "success") return startIdentityPushSuccess(receiverPort);
  return startIdentityPushFailure(receiverPort);
}

/**
 * Spin up an exported fulfillment-core mock for box-office or
 * scanner-ingest integration tests. "success" returns realistic happy
 * shapes with idempotency replay support; "failure" returns
 * UNAVAILABLE on every method by default, with an optional per-method
 * override map for finer control.
 */
export function startFulfillmentMock(
  kind: "success"
): Promise<FulfillmentSuccessHandle>;
export function startFulfillmentMock(
  kind: "failure",
  overrides?: FulfillmentMockFailureOverrides
): Promise<FulfillmentFailureHandle>;
export function startFulfillmentMock(
  kind: MockKind,
  overrides?: FulfillmentMockFailureOverrides
): Promise<FulfillmentSuccessHandle | FulfillmentFailureHandle> {
  if (kind === "success") return startFulfillmentMockSuccess();
  return startFulfillmentMockFailure(overrides);
}

export type {
  IdentityPushHelper,
  IdentityPushFailureHelper,
  FulfillmentSuccessHandle,
  FulfillmentFailureHandle,
  FulfillmentMockFailureOverrides,
};
