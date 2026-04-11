'use strict';

// Signing key rotation table. The /.well-known/jwks.json endpoint
// reads active + previous rows from here. The env JWT_PRIVATE_KEY_PEM
// is the bootstrap secret only — on first boot src/lib/keys.ts seeds
// an 'active' row from it. After that the DB is the runtime source of
// truth.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('jwks_keys', {
      kid: {
        type: Sequelize.STRING(255),
        primaryKey: true,
        allowNull: false,
      },
      alg: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'RS256',
      },
      use: {
        type: Sequelize.STRING(8),
        allowNull: false,
        defaultValue: 'sig',
      },
      // Private key, PKCS8 PEM. Pino logger redacts this field name.
      private_pem: { type: Sequelize.TEXT, allowNull: false },
      public_jwk: { type: Sequelize.JSONB, allowNull: false },
      status: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'active',
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
      rotated_at: { type: Sequelize.DATE, allowNull: true },
    });

    await queryInterface.addIndex('jwks_keys', ['status'], {
      name: 'jwks_keys_status_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('jwks_keys');
  },
};
