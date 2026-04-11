'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tickets', {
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
      tier_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'event_tier_inventory', key: 'id' },
      },
      event_seat_id: { type: Sequelize.UUID, allowNull: true },
      kind: { type: Sequelize.STRING(16), allowNull: false },
      buyer_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'buyers', key: 'id' },
      },
      order_id: { type: Sequelize.UUID, allowNull: false },
      scan_code_hash: { type: Sequelize.STRING(128), allowNull: false, unique: true },
      qr_payload: { type: Sequelize.TEXT, allowNull: false },
      status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'issued' },
      redeemed_at: { type: Sequelize.DATE, allowNull: true },
      redeemed_by_device_id: { type: Sequelize.UUID, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('tickets', ['tenant_id'], { name: 'tickets_tenant_id_idx' });
    await queryInterface.addIndex('tickets', ['event_id'], { name: 'tickets_event_id_idx' });
    await queryInterface.addIndex('tickets', ['buyer_id'], { name: 'tickets_buyer_id_idx' });
    await queryInterface.addIndex('tickets', ['order_id'], { name: 'tickets_order_id_idx' });
    await queryInterface.addIndex('tickets', ['status'], { name: 'tickets_status_idx' });
    await applyTenantPolicies(queryInterface, 'tickets');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'tickets');
    await queryInterface.dropTable('tickets');
  },
};
