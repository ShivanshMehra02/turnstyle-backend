'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('hold_items', {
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
      hold_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'holds', key: 'id' },
      },
      tier_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'event_tier_inventory', key: 'id' },
      },
      kind: { type: Sequelize.STRING(16), allowNull: false },
      seat_ids: { type: Sequelize.JSONB, allowNull: true },
      ga_quantity: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('hold_items', ['tenant_id'], { name: 'hold_items_tenant_id_idx' });
    await queryInterface.addIndex('hold_items', ['hold_id'], { name: 'hold_items_hold_id_idx' });
    await applyTenantPolicies(queryInterface, 'hold_items');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'hold_items');
    await queryInterface.dropTable('hold_items');
  },
};
