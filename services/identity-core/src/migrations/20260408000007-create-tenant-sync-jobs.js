'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

// tenant_sync_jobs is internal bookkeeping for the sequential push chain.
// Only services touch it (no end-user RPCs read from it directly).

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tenant_sync_jobs', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      tenant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tenants', key: 'id' },
      },
      tenant_version: { type: Sequelize.BIGINT, allowNull: false },
      target_service: { type: Sequelize.STRING(64), allowNull: false },
      chain_position: { type: Sequelize.INTEGER, allowNull: false },
      status: {
        type: Sequelize.STRING(32),
        allowNull: false,
        defaultValue: 'pending',
      },
      attempt_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      next_attempt_at: { type: Sequelize.DATE, allowNull: true },
      succeeded_at: { type: Sequelize.DATE, allowNull: true },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      failure_ticket_id: { type: Sequelize.UUID, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex(
      'tenant_sync_jobs',
      ['tenant_id', 'target_service', 'tenant_version'],
      { unique: true, name: 'tenant_sync_jobs_dedupe_idx' },
    );
    await queryInterface.addIndex('tenant_sync_jobs', ['status'], {
      name: 'tenant_sync_jobs_status_idx',
    });
    await queryInterface.addIndex('tenant_sync_jobs', ['next_attempt_at'], {
      name: 'tenant_sync_jobs_next_attempt_at_idx',
    });

    await applyVendorPolicies(queryInterface, 'tenant_sync_jobs');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'tenant_sync_jobs');
    await queryInterface.dropTable('tenant_sync_jobs');
  },
};
