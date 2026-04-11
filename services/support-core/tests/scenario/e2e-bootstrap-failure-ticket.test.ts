// LOAD-BEARING scenario test (per docs/prompts/05-support-core.md §"Done
// when"). Drives identity-core + support-core + box-office: forces box-
// office's SyncTenant to fail and asserts identity-core files a
// TENANT_PROVISIONING_FAILURE ticket against support-core, addressable by
// public_id, with payload_json referencing tenant_sync_jobs.id.
//
// This is the test that proves the circular dependency in the state-sync
// chain is resolved: support-core has the tenant projection BEFORE
// box-office is asked to accept it, so the failure-ticket fallback can
// always land.
//
// Currently skipped — the cross-service docker-compose stack described in
// docs/prompts/08-bootstrap-and-pipeline.md is not yet runnable from the
// support-core agent's working directory. This file lands now so the spec
// shape is recorded; the .skip is removed when the bootstrap pipeline can
// boot the three services together.
//
// TODO: unskip once the root docker-compose can boot identity-core +
// support-core + box-office and we can drive a forced failure via a test
// hook on box-office.
import { describe, test } from "bun:test";

describe.skip("e2e: identity-core failure files a ticket in support-core", () => {
  test("ticket lands with public_id, tenant projection present, payload_json references tenant_sync_jobs.id", () => {
    // see TODO above
  });
});
