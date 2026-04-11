// E2E: identity-core commits its row, the auth-gateway call fails,
// the row is left as provisioning_status='failed', and the (eventual)
// reconciler retries and flips it to 'provisioned'.
//
// SKIPPED. Three prerequisites:
//   1. Identity-core handler that drives the provisioning step.
//   2. Identity-core reconciler worker (does not exist yet — see
//      docs/context/05-auth-identity-seam.md "failure → ticket flow").
//   3. Root compose stack.
//
// The locked rollback rule that this test will eventually verify is
// documented in docs/context/05-auth-identity-seam.md and is the
// most-likely-to-be-misimplemented part of the seam, so leaving the
// shell here as a forcing function for the next agent.
describe.skip('e2e: provisioning failure → reconciler retry', () => {
  it.skip('TODO(identity-core): build provisioning reconciler', () => {
    // intentionally empty
  });
});
