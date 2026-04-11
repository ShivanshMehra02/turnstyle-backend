// E2E: a partial IssueTickets failure in box-office's order saga drops the
// order into support_review and files a MANUAL_REVIEW ticket in
// support-core with the right order reference.
//
// Skipped pending the cross-service stack — see e2e-bootstrap-failure-ticket
// for the same TODO. Both tests light up together.
import { describe, test } from "bun:test";

describe.skip("e2e: box-office saga support_review files MANUAL_REVIEW ticket", () => {
  test("ticket has category=manual_review and related_order_id set", () => {
    // see TODO in e2e-bootstrap-failure-ticket
  });
});
