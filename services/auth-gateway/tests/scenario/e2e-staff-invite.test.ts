// E2E: identity-core staff invite → auth-gateway row with
// status='force_password_reset' → /password/reset/confirm → sign-in
// with kind='staff'.
//
// SKIPPED. Same prerequisites as e2e-buyer-provision: the
// identity-core staff-invite RPC + the root compose stack.
describe.skip('e2e: staff invite through identity-core', () => {
  it.skip('TODO(identity-core): write the staff invite handler', () => {
    // intentionally empty
  });
});
