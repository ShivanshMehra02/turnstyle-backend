'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('idempotency_keys', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4,
      },
      tenant_id: { type: Sequelize.UUID, allowNull: false },
      key: { type: Sequelize.STRING(255), allowNull: false },
      operation: { type: Sequelize.STRING(64), allowNull: false },
      response: { type: Sequelize.JSONB, allowNull: false },
      expires_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('idempotency_keys', ['tenant_id'], { name: 'idempotency_keys_tenant_id_idx' });
    await queryInterface.addIndex('idempotency_keys', ['tenant_id', 'key'], {
      unique: true,
      name: 'idempotency_keys_tenant_key_idx',
    });
    await applyTenantPolicies(queryInterface, 'idempotency_keys');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'idempotency_keys');
    await queryInterface.dropTable('idempotency_keys');
  },
};
