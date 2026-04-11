'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

// Buyers are global. No tenant_id, no tenant-scoped RLS.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('buyers', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      email: { type: Sequelize.STRING(255), allowNull: false },
      display_name: { type: Sequelize.STRING(255), allowNull: true },
      auth_id: { type: Sequelize.STRING(255), allowNull: false },
      gateway_customer_id: { type: Sequelize.STRING(255), allowNull: true },
      version: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('buyers', ['email'], {
      unique: true,
      name: 'buyers_email_idx',
    });
    await queryInterface.addIndex('buyers', ['auth_id'], {
      unique: true,
      name: 'buyers_auth_id_idx',
    });

    await applyVendorPolicies(queryInterface, 'buyers');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'buyers');
    await queryInterface.dropTable('buyers');
  },
};
