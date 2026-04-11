// Mock counterparties for auth-gateway. Other services in the
// monorepo (chiefly identity-core, which holds the only client of
// the /_internal/admin surface) import these via a relative path:
//
//   import { startSuccessMock, startFailureMock }
//     from '../../../auth-gateway/tests/mocks';
//
// They implement the same wire surface as the real service, so the
// importing test exercises its own real client + serialization +
// HMAC code against an in-process express server.
//
// See docs/prompts/post-bootstrap/00-shared-preamble.md, "The
// mock-counterparty testing pattern" for the rationale.
export {
  startSuccessMock,
  type MockHandle as SuccessMockHandle,
} from './auth-gateway.http.success';
export {
  startFailureMock,
  type FailureAdminMode,
  type FailureMockOptions,
  type MockHandle as FailureMockHandle,
} from './auth-gateway.http.failure';
