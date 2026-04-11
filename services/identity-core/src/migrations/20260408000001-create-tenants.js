'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

// Tenants are owned by identity-core (authoritative). They have NO
// tenant_id column themselves, so they use vendor-style policies:
// nucleus_owner full access, nucleus_services full access, no
// authenticated-user direct access (users only see tenants they're
// members of, enforced via memberships RLS).

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tenants', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      name: { type: Sequelize.STRING(255), allowNull: false },
      slug: { type: Sequelize.STRING(64), allowNull: false },
      status: {
        type: Sequelize.STRING(32),
        allowNull: false,
        defaultValue: 'pending',
      },
      version: {
        type: Sequelize.BIGINT,
        allowNull: false,
        defaultValue: 0,
      },
      last_sync_completed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
    });

    await queryInterface.addIndex('tenants', ['name'], {
      unique: true,
      name: 'tenants_name_idx',
    });
    await queryInterface.addIndex('tenants', ['slug'], {
      unique: true,
      name: 'tenants_slug_idx',
    });
    await queryInterface.addIndex('tenants', ['status'], {
      name: 'tenants_status_idx',
    });

    await applyVendorPolicies(queryInterface, 'tenants');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'tenants');
    await queryInterface.dropTable('tenants');
  },
};
