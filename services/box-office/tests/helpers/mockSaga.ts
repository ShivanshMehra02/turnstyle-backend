// Wires an OrderSaga against the mock counterparties under tests/mocks/.
// Used by every integration test in pass 3.
//
// Returns a "rig" object holding the saga, every mock handle, and a
// stop() that tears them all down. Tests should construct one rig in
// beforeEach and stop() it in afterEach so each test gets a fresh
// 127.0.0.1:0 binding (no port collisions, no shared state).
//
// All three gRPC counterparties (fulfillment-core, payment-gateway,
// support-core) are spun up by default. Failure mocks are opt-in via
// the BuildRigOptions discriminated unions. The compensator-driven
// tests that file support tickets read from rig.support.filed to
// assert the call was observed.

import { OrderSaga } from "../../src/sagas/orchestrator";
import { FulfillmentClientWrapper } from "../../src/grpc/clients/fulfillment";
import { SupportClientWrapper } from "../../src/grpc/clients/support";
import { PaymentGatewayClient } from "../../src/sagas/paymentGateway";
import {
  startFulfillmentSuccessMock,
  startFulfillmentFailureMock,
  startPaymentGatewaySuccessMock,
  startPaymentGatewayFailureMock,
  startSupportSuccessMock,
  type FulfillmentSuccessHandle,
  type FulfillmentFailureHandle,
  type FulfillmentFailureOverrides,
  type PaymentSuccessHandle,
  type PaymentFailureHandle,
  type PaymentFailureMockOptions,
  type SupportSuccessHandle,
} from "../mocks";

export interface SagaRig {
  saga: OrderSaga;
  // Direct deps handle for tests that need to invoke compensators
  // outside the saga (hold-expiry-sweep is the only such test).
  deps: {
    fulfillment: FulfillmentClientWrapper;
    support: SupportClientWrapper;
    paymentGateway: PaymentGatewayClient;
  };
  fulfillment: FulfillmentSuccessHandle | FulfillmentFailureHandle;
  payment: PaymentSuccessHandle | PaymentFailureHandle;
  support: SupportSuccessHandle;
  // Convenience pointers for tests that want the strongly-typed view.
  fulfillmentSuccess?: FulfillmentSuccessHandle;
  fulfillmentFailure?: FulfillmentFailureHandle;
  paymentSuccess?: PaymentSuccessHandle;
  paymentFailure?: PaymentFailureHandle;
  stop: () => Promise<void>;
}

export interface BuildRigOptions {
  fulfillment?: "success" | { failure: FulfillmentFailureOverrides };
  payment?: "success" | { failure: PaymentFailureMockOptions };
  webhookSecret?: string;
}

export async function buildSagaRig(opts: BuildRigOptions = {}): Promise<SagaRig> {
  // ---- fulfillment ----
  let fulfillmentMock: FulfillmentSuccessHandle | FulfillmentFailureHandle;
  let fulfillmentSuccess: FulfillmentSuccessHandle | undefined;
  let fulfillmentFailure: FulfillmentFailureHandle | undefined;
  if (!opts.fulfillment || opts.fulfillment === "success") {
    fulfillmentSuccess = await startFulfillmentSuccessMock();
    fulfillmentMock = fulfillmentSuccess;
  } else {
    fulfillmentFailure = await startFulfillmentFailureMock(opts.fulfillment.failure);
    fulfillmentMock = fulfillmentFailure;
  }

  // ---- payment ----
  let paymentMock: PaymentSuccessHandle | PaymentFailureHandle;
  let paymentSuccess: PaymentSuccessHandle | undefined;
  let paymentFailure: PaymentFailureHandle | undefined;
  if (!opts.payment || opts.payment === "success") {
    paymentSuccess = await startPaymentGatewaySuccessMock({
      webhookSecret: opts.webhookSecret,
    });
    paymentMock = paymentSuccess;
  } else {
    paymentFailure = await startPaymentGatewayFailureMock(opts.payment.failure);
    paymentMock = paymentFailure;
  }

  // ---- support ----
  const supportMock = await startSupportSuccessMock();

  const fulfillmentClient = new FulfillmentClientWrapper(fulfillmentMock.address);
  const paymentClient = new PaymentGatewayClient(paymentMock.baseUrl);
  const supportClient = new SupportClientWrapper(supportMock.address);

  const saga = new OrderSaga({
    fulfillment: fulfillmentClient,
    support: supportClient,
    paymentGateway: paymentClient,
  });

  return {
    saga,
    deps: {
      fulfillment: fulfillmentClient,
      support: supportClient,
      paymentGateway: paymentClient,
    },
    fulfillment: fulfillmentMock,
    payment: paymentMock,
    support: supportMock,
    fulfillmentSuccess,
    fulfillmentFailure,
    paymentSuccess,
    paymentFailure,
    stop: async () => {
      try {
        fulfillmentClient.close();
      } catch {
        /* ignore */
      }
      try {
        supportClient.close();
      } catch {
        /* ignore */
      }
      await fulfillmentMock.stop();
      await paymentMock.stop();
      await supportMock.stop();
    },
  };
}
