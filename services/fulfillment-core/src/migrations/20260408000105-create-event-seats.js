'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('event_seats', {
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
      section_id: { type: Sequelize.UUID, allowNull: false },
      seat_label: { type: Sequelize.STRING(64), allowNull: false },
      tier_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'event_tier_inventory', key: 'id' },
      },
      status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'available' },
      hold_id: { type: Sequelize.UUID, allowNull: true },
      ticket_id: { type: Sequelize.UUID, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('event_seats', ['tenant_id'], { name: 'event_seats_tenant_id_idx' });
    await queryInterface.addIndex('event_seats', ['event_id', 'section_id', 'seat_label'], {
      unique: true,
      name: 'event_seats_event_section_label_idx',
    });
    await queryInterface.addIndex('event_seats', ['event_id', 'status'], { name: 'event_seats_event_status_idx' });
    await queryInterface.addIndex('event_seats', ['hold_id'], { name: 'event_seats_hold_id_idx' });
    await applyTenantPolicies(queryInterface, 'event_seats');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'event_seats');
    await queryInterface.dropTable('event_seats');
  },
};
