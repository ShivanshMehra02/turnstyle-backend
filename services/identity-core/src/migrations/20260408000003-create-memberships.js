'use strict';

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

// Memberships is the table the auth.user_tenant_ids() helper reads from.
// That helper runs as SECURITY DEFINER, so it can bypass RLS — but the
// table itself still needs RLS for direct querying (e.g. an admin
// listing their orgs from /me/memberships).

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('memberships', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
      },
      tenant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tenants', key: 'id' },
      },
      role: {
        type: Sequelize.STRING(32),
        allowNull: false,
        defaultValue: 'agent',
      },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
      version: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('memberships', ['user_id'], { name: 'memberships_user_id_idx' });
    await queryInterface.addIndex('memberships', ['tenant_id'], { name: 'memberships_tenant_id_idx' });
    await queryInterface.addIndex('memberships', ['user_id', 'tenant_id'], {
      unique: true,
      name: 'memberships_user_tenant_idx',
    });

    await applyTenantPolicies(queryInterface, 'memberships');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'memberships');
    await queryInterface.dropTable('memberships');
  },
};
