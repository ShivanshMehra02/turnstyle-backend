'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('idempotency_keys', 'request_hash', {
      type: Sequelize.STRING(64),
      allowNull: true, // nullable for backward compat with existing rows
    });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('idempotency_keys', 'request_hash');
  },
};
