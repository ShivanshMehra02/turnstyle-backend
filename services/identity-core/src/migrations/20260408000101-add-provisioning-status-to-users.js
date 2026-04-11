'use strict';

// Adds provisioning status tracking to identity-core's users table.
//
// Why: identity-core commits the user row BEFORE calling
// auth-gateway's internal admin API to provision the credential. If
// the auth call fails, we do NOT roll back — that path is harder to
// reason about than a known-bad row + a known-bad ticket. Instead we
// flip provisioning_status to 'failed' and let the reconciler retry.
// See docs/context/05-auth-identity-seam.md for the full argument.
//
// Values:
//   'pending'      row written, auth call not yet attempted (or in flight)
//   'provisioned'  auth-gateway confirmed
//   'failed'       auth-gateway call failed; reconciler will retry

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'provisioning_status', {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'pending',
    });
    await queryInterface.addColumn('users', 'provisioning_error', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.addIndex('users', ['provisioning_status'], {
      name: 'users_provisioning_status_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('users', 'users_provisioning_status_idx');
    await queryInterface.removeColumn('users', 'provisioning_error');
    await queryInterface.removeColumn('users', 'provisioning_status');
  },
};
