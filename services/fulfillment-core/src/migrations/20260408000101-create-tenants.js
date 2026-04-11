'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tenants', {
      id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
      name: { type: Sequelize.STRING(255), allowNull: false, unique: true },
      status: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'active' },
      version: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('tenants', ['status'], { name: 'tenants_status_idx' });
    await applyVendorPolicies(queryInterface, 'tenants');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'tenants');
    await queryInterface.dropTable('tenants');
  },
};
