// Barrel for the mock-counterparty fixtures used by box-office's
// integration test matrix. Every mock binds to 127.0.0.1:0 and returns
// a `{ port, ..., stop }` handle so tests can spin up isolated instances
// per test file (no shared state across tests).
//
// See backend/docs/architecture/MOCK_COUNTERPARTIES.md (cross-service)
// and the post-bootstrap pass-3 plan for how these slot into the test
// pyramid: integration tests use these wire-level mocks; unit tests
// continue to use plain function fakes for narrow contract assertions.

export {
  startFulfillmentSuccessMock,
  type MockHandle as FulfillmentSuccessHandle,
  type MockCall as FulfillmentMockCall,
} from "./fulfillment-core.grpc.success";

export {
  startFulfillmentFailureMock,
  type FailureMockHandle as FulfillmentFailureHandle,
  type FailureMockCall as FulfillmentFailureMockCall,
  type FulfillmentFailureOverrides,
  type Verdict as FulfillmentVerdict,
} from "./fulfillment-core.grpc.failure";

export {
  startPaymentGatewaySuccessMock,
  type PaymentMockHandle as PaymentSuccessHandle,
  type PaymentMockCall,
  type PaymentSuccessMockOptions,
} from "./payment-gateway.http.success";

export {
  startPaymentGatewayFailureMock,
  type PaymentFailureMockHandle as PaymentFailureHandle,
  type PaymentFailureMockOptions,
  type PaymentFailureMode,
} from "./payment-gateway.http.failure";

export { signAndPostWebhook, type SignAndPostArgs } from "./payment-gateway.http.webhooks";

export {
  pushSyncTenant,
  pushSyncBuyer,
  type PushSyncTenantArgs,
  type PushSyncBuyerArgs,
  type SyncAck,
} from "./identity-core.grpc.client";

export {
  startSupportSuccessMock,
  type SupportSuccessHandle,
  type SupportFiledTicket,
} from "./support-core.grpc.success";
