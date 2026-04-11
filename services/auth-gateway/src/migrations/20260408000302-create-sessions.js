'use strict';

// Refresh-token / device registry. One row per active refresh token.
// ON DELETE CASCADE so admin DELETE on a user wipes their sessions
// without a separate call.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('sessions', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      user_sub: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'sub' },
        onDelete: 'CASCADE',
      },
      // sha256 of the refresh token bytes. Plaintext only exists in
      // the buyer's wallet / browser.
      refresh_token_hash: { type: Sequelize.TEXT, allowNull: false },
      device_label: { type: Sequelize.TEXT, allowNull: true },
      user_agent: { type: Sequelize.TEXT, allowNull: true },
      ip: { type: Sequelize.INET, allowNull: true },
      issued_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.addIndex('sessions', ['refresh_token_hash'], {
      unique: true,
      name: 'sessions_refresh_token_hash_idx',
    });
    await queryInterface.addIndex('sessions', ['user_sub'], {
      name: 'sessions_user_sub_idx',
    });
    await queryInterface.addIndex('sessions', ['expires_at'], {
      name: 'sessions_expires_at_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('sessions');
  },
};
