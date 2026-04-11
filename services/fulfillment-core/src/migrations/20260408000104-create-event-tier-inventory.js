'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('event_tier_inventory', {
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
      tier_id: { type: Sequelize.UUID, allowNull: false },
      name: { type: Sequelize.STRING(64), allowNull: false },
      kind: { type: Sequelize.STRING(16), allowNull: false },
      ga_capacity: { type: Sequelize.INTEGER, allowNull: true },
      ga_held: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ga_issued: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('event_tier_inventory', ['tenant_id'], { name: 'event_tier_inventory_tenant_id_idx' });
    await queryInterface.addIndex('event_tier_inventory', ['event_id'], { name: 'event_tier_inventory_event_id_idx' });
    await queryInterface.addIndex('event_tier_inventory', ['event_id', 'tier_id'], {
      unique: true,
      name: 'event_tier_inventory_event_tier_idx',
    });
    await applyTenantPolicies(queryInterface, 'event_tier_inventory');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'event_tier_inventory');
    await queryInterface.dropTable('event_tier_inventory');
  },
};
