// Public entry for the support-core mock counterparties.
//
// Identity-core's integration tests import from
// `services/support-core/tests/mocks` (this file). The factory hides the
// success / failure split behind a single `kind` parameter so test code
// reads naturally:
//
//   const mock = await startMock("success");
//   try {
//     // point your client at `127.0.0.1:${mock.port}` ...
//   } finally {
//     await mock.stop();
//   }
//
// See `support-core.grpc.success.ts` and `support-core.grpc.failure.ts`
// for the wire-level details. Both spin up real `@grpc/grpc-js` Servers
// against the actual `.proto` files — neither imports anything from
// `services/support-core/src/`.
import { startSuccessMock } from "./support-core.grpc.success";
import { startFailureMock } from "./support-core.grpc.failure";

export type MockKind = "success" | "failure";

export interface MockHandle {
  port: number;
  stop(): Promise<void>;
}

export function startMock(kind: MockKind): Promise<MockHandle> {
  return kind === "success" ? startSuccessMock() : startFailureMock();
}

export { startSuccessMock, startFailureMock };
