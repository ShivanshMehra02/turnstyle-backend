// Public entry point for the mock counterparties under tests/mocks/.
// Tests should `import { startAuthGatewayMockSuccess } from
// 'tests/mocks'` and not reach into the per-service files unless they
// need the engine internals.

export { startMock } from './_grpc-engine';
export type { SyncMock, MockKind, MockServiceName } from './_grpc-engine';

export { startSupportCoreMockSuccess } from './support-core.grpc.success';
export { startSupportCoreMockFailure } from './support-core.grpc.failure';
export { startBoxOfficeMockSuccess } from './box-office.grpc.success';
export { startBoxOfficeMockFailure } from './box-office.grpc.failure';
export { startFulfillmentCoreMockSuccess } from './fulfillment-core.grpc.success';
export { startFulfillmentCoreMockFailure } from './fulfillment-core.grpc.failure';
export { startScannerIngestMockSuccess } from './scanner-ingest.grpc.success';
export { startScannerIngestMockFailure } from './scanner-ingest.grpc.failure';

export { startAuthGatewayMockSuccess } from './auth-gateway.http.success';
export type { AuthGatewayMock } from './auth-gateway.http.success';
export { startAuthGatewayMockFailure } from './auth-gateway.http.failure';
export type { AuthGatewayMockFailure, FailureMode } from './auth-gateway.http.failure';
