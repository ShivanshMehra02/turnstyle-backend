'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('api_keys', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      name: { type: Sequelize.STRING(128), allowNull: false },
      key_prefix: { type: Sequelize.STRING(32), allowNull: false },
      key_hash: { type: Sequelize.STRING(255), allowNull: false },
      scopes: { type: Sequelize.TEXT, allowNull: false },
      last_used_at: { type: Sequelize.DATE, allowNull: true },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('api_keys', ['key_prefix'], {
      unique: true,
      name: 'api_keys_key_prefix_idx',
    });
    await queryInterface.addIndex('api_keys', ['revoked_at'], {
      name: 'api_keys_revoked_at_idx',
    });

    await applyVendorPolicies(queryInterface, 'api_keys');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'api_keys');
    await queryInterface.dropTable('api_keys');
  },
};
