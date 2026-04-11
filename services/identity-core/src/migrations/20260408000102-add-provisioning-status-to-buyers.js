'use strict';

// Same provisioning_status / provisioning_error pattern as users, on
// buyers. See 20260408000101-add-provisioning-status-to-users.js for
// the rollback-rule rationale.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('buyers', 'provisioning_status', {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'pending',
    });
    await queryInterface.addColumn('buyers', 'provisioning_error', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.addIndex('buyers', ['provisioning_status'], {
      name: 'buyers_provisioning_status_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('buyers', 'buyers_provisioning_status_idx');
    await queryInterface.removeColumn('buyers', 'provisioning_error');
    await queryInterface.removeColumn('buyers', 'provisioning_status');
  },
};
