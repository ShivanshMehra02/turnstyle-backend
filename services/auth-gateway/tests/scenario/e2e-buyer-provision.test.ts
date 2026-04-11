// E2E: identity-core buyer sign-up → auth-gateway credential row.
//
// SKIPPED. Two prerequisites are missing:
//   1. Identity-core has no buyer-signup REST handler yet — the
//      services/identity-core/src/services/ and grpc/service/ trees
//      are still empty (see prompts/02-identity-core.md).
//   2. Root docker-compose.yml does not exist yet (see
//      prompts/08-bootstrap-and-pipeline.md). The test needs both
//      services booted against the same Postgres cluster with two
//      databases.
//
// When unskipping: build the identity-core handler, point this test
// at the compose stack, assert that the buyer row in identity-core
// and the credential row in auth-gateway share the same `sub`, and
// that signing in via auth-gateway returns that sub.
describe.skip('e2e: buyer provision through identity-core', () => {
  it.skip('TODO(identity-core): write the buyer signup handler', () => {
    // intentionally empty
  });
});
