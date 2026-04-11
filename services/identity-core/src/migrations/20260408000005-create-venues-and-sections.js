'use strict';

const { applyVendorPolicies, dropTablePolicies } = require('../lib/rls');

// Venues and sections are platform-owned catalog. Global, no tenant_id.

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('venues', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      slug: { type: Sequelize.STRING(128), allowNull: false },
      name: { type: Sequelize.STRING(255), allowNull: false },
      city: { type: Sequelize.STRING(128), allowNull: false },
      country: { type: Sequelize.STRING(2), allowNull: false },
      timezone: { type: Sequelize.STRING(64), allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('venues', ['slug'], {
      unique: true,
      name: 'venues_slug_idx',
    });
    await queryInterface.addIndex('venues', ['city'], { name: 'venues_city_idx' });

    await queryInterface.createTable('sections', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      venue_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'venues', key: 'id' },
      },
      name: { type: Sequelize.STRING(128), allowNull: false },
      kind: { type: Sequelize.STRING(16), allowNull: false },
      capacity: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('sections', ['venue_id'], {
      name: 'sections_venue_id_idx',
    });
    await queryInterface.addIndex('sections', ['venue_id', 'name'], {
      unique: true,
      name: 'sections_venue_name_idx',
    });

    await applyVendorPolicies(queryInterface, 'venues');
    await applyVendorPolicies(queryInterface, 'sections');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'sections');
    await dropTablePolicies(queryInterface, 'venues');
    await queryInterface.dropTable('sections');
    await queryInterface.dropTable('venues');
  },
};
