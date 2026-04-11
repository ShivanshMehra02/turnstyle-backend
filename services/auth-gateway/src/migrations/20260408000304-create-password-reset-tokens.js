'use strict';

// Outstanding password-reset links. ON DELETE CASCADE so deleting a
// user wipes their pending resets without a separate call.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('password_reset_tokens', {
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
      // sha256 of the reset token bytes. Plaintext only ever exists in
      // the user's email and the browser tab they opened it in.
      token_hash: { type: Sequelize.TEXT, allowNull: false },
      issued_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      consumed_at: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.addIndex('password_reset_tokens', ['token_hash'], {
      unique: true,
      name: 'password_reset_tokens_token_hash_idx',
    });
    await queryInterface.addIndex('password_reset_tokens', ['user_sub'], {
      name: 'password_reset_tokens_user_sub_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('password_reset_tokens');
  },
};
