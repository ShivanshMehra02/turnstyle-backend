'use strict';

const { applyVenueOwnershipPolicies, applyVenueChildPolicies, dropTablePolicies } = require('../lib/rls');

// Extends venues with tenant ownership (nullable tenant_id), layout JSONB,
// and version columns. Creates the seats table with position JSONB for
// seat-map rendering. Updates RLS policies to the venue-ownership hybrid
// model (platform venues visible to all, organizer venues scoped to tenant).

module.exports = {
  async up(queryInterface, Sequelize) {
    // ── venues: add tenant ownership, layout, version ──
    await queryInterface.addColumn('venues', 'tenant_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'tenants', key: 'id' },
      onDelete: 'CASCADE',
    });
    await queryInterface.addColumn('venues', 'version', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    });
    await queryInterface.addColumn('venues', 'layout', {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    });

    await queryInterface.addIndex('venues', ['tenant_id'], {
      name: 'venues_tenant_id_idx',
    });

    // ── sections: add layout, version ──
    await queryInterface.addColumn('sections', 'version', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    });
    await queryInterface.addColumn('sections', 'layout', {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    });

    // ── seats table ──
    await queryInterface.createTable('seats', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      section_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'sections', key: 'id' },
        onDelete: 'CASCADE',
      },
      label: { type: Sequelize.STRING(16), allowNull: false },
      row: { type: Sequelize.STRING(8), allowNull: false },
      number: { type: Sequelize.INTEGER, allowNull: false },
      position: { type: Sequelize.JSONB, allowNull: true, defaultValue: null },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    await queryInterface.addIndex('seats', ['section_id'], {
      name: 'seats_section_id_idx',
    });
    await queryInterface.addIndex('seats', ['section_id', 'label'], {
      unique: true,
      name: 'seats_section_label_idx',
    });

    // ── Update RLS policies ──
    // Drop old vendor-style policies that gave blanket access
    await dropTablePolicies(queryInterface, 'venues');
    await dropTablePolicies(queryInterface, 'sections');

    // Apply new venue-ownership hybrid policies
    await applyVenueOwnershipPolicies(queryInterface, 'venues');
    // Sections and seats inherit venue visibility transitively
    await applyVenueChildPolicies(queryInterface, 'sections');
    await applyVenueChildPolicies(queryInterface, 'seats');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'seats');
    await dropTablePolicies(queryInterface, 'sections');
    await dropTablePolicies(queryInterface, 'venues');

    await queryInterface.dropTable('seats');

    await queryInterface.removeColumn('sections', 'layout');
    await queryInterface.removeColumn('sections', 'version');
    await queryInterface.removeColumn('venues', 'layout');
    await queryInterface.removeColumn('venues', 'version');
    await queryInterface.removeColumn('venues', 'tenant_id');

    // Restore old vendor policies
    const { applyVendorPolicies } = require('../lib/rls');
    await applyVendorPolicies(queryInterface, 'venues');
    await applyVendorPolicies(queryInterface, 'sections');
  },
};
