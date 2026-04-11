'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('buyers', {
      id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
      email: { type: Sequelize.STRING(255), allowNull: false, unique: true },
      display_name: { type: Sequelize.STRING(255), allowNull: true },
      auth_id: { type: Sequelize.STRING(255), allowNull: false, unique: true },
      version: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await applyVendorPolicies(queryInterface, 'buyers');
  },
  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'buyers');
    await queryInterface.dropTable('buyers');
  },
};
