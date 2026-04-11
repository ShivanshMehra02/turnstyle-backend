'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('event_inventory', {
      id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
      tenant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tenants', key: 'id' },
      },
      venue_id: { type: Sequelize.UUID, allowNull: false },
      status: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'open' },
      starts_at: { type: Sequelize.DATE, allowNull: false },
      ends_at: { type: Sequelize.DATE, allowNull: false },
      version: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('event_inventory', ['tenant_id'], { name: 'event_inventory_tenant_id_idx' });
    await queryInterface.addIndex('event_inventory', ['status'], { name: 'event_inventory_status_idx' });
    await applyTenantPolicies(queryInterface, 'event_inventory');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'event_inventory');
    await queryInterface.dropTable('event_inventory');
  },
};
