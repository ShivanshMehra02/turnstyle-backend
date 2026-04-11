'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('holds', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4,
      },
      tenant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tenants', key: 'id' },
      },
      event_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'event_inventory', key: 'id' },
      },
      order_id: { type: Sequelize.UUID, allowNull: false },
      status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'active' },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('holds', ['tenant_id'], { name: 'holds_tenant_id_idx' });
    await queryInterface.addIndex('holds', ['event_id'], { name: 'holds_event_id_idx' });
    await queryInterface.addIndex('holds', ['order_id'], { name: 'holds_order_id_idx' });
    await queryInterface.addIndex('holds', ['status'], { name: 'holds_status_idx' });
    await applyTenantPolicies(queryInterface, 'holds');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'holds');
    await queryInterface.dropTable('holds');
  },
};
