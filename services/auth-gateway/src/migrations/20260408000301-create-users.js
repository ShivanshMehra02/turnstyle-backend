'use strict';

// auth-gateway users. NO tenant_id, NO RLS. See src/lib/README.md for
// why this is the only service in the platform that doesn't reach for
// applyTenantPolicies / applyVendorPolicies. The boundary lives at the
// database level, not the row level.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('users', {
      // Caller-supplied (identity-core generates). Returned as the JWT
      // 'sub' claim and used downstream to look up identity rows.
      sub: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
      },
      email: { type: Sequelize.STRING(255), allowNull: false },
      email_verified: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      // argon2id hash. Never plaintext.
      password_hash: { type: Sequelize.TEXT, allowNull: false },
      // 'staff' | 'buyer'. The cross-kind login refusal hinges on this.
      kind: { type: Sequelize.STRING(16), allowNull: false },
      // 'active' | 'disabled' | 'force_password_reset'
      status: {
        type: Sequelize.STRING(32),
        allowNull: false,
        defaultValue: 'active',
      },
      // Cognito-style opaque groups. Shipped verbatim into the JWT.
      groups: {
        type: Sequelize.ARRAY(Sequelize.TEXT),
        allowNull: false,
        defaultValue: [],
      },
      failed_attempts: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      locked_until: { type: Sequelize.DATE, allowNull: true },
      last_sign_in_at: { type: Sequelize.DATE, allowNull: true },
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

    await queryInterface.addIndex('users', ['email'], {
      unique: true,
      name: 'users_email_idx',
    });
    await queryInterface.addIndex('users', ['status'], {
      name: 'users_status_idx',
    });
    await queryInterface.addIndex('users', ['kind'], {
      name: 'users_kind_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('users');
  },
};
