'use strict';

// Per-attempt redemption audit. The post-bootstrap e2e suite (see
// tests/e2e/scenarios/double-scan.test.ts) queries this table directly
// and the post-bootstrap fulfillment-core prompt's Redeem semantics
// require per-attempt tracking so a duplicate scan from a DIFFERENT
// scanner can be flagged for support.
//
// Exactly one row per ticket has is_first=true (the winning redemption).
// Every additional scan attempt inserts an audit row with is_first=false.
// The partial unique index on (ticket_id) WHERE is_first = true is the
// hard guarantee against double-issue.

const { applyTenantPolicies, dropTablePolicies } = require('../lib/rls');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('ticket_redemptions', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      tenant_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tenants', key: 'id' },
      },
      ticket_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tickets', key: 'id' },
      },
      redeemed_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
      // The device that performed the scan. UUID matches scanner-ingest's
      // device registry; we store it as opaque from fulfillment's view.
      scanner_id: {
        type: Sequelize.UUID,
        allowNull: false,
      },
      // Free-form gate label like 'gate-1' carried through from the scan
      // payload. NULLable because not every ingestion path knows it.
      gate: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      // True for the winning row (the actual successful redemption).
      // False for every subsequent duplicate-attempt audit row.
      is_first: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
      },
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

    await queryInterface.addIndex('ticket_redemptions', ['tenant_id', 'ticket_id'], {
      name: 'ticket_redemptions_tenant_ticket_idx',
    });

    // Hard oversell guarantee: at most one is_first=true row per ticket.
    // Concurrent first-redemption attempts race here; the loser catches
    // the unique-violation in the query layer and converts it to a
    // duplicate-attempt audit row.
    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX ticket_redemptions_first_unique
      ON ticket_redemptions (ticket_id)
      WHERE is_first = true;
    `);

    await applyTenantPolicies(queryInterface, 'ticket_redemptions');
  },

  async down(queryInterface) {
    await dropTablePolicies(queryInterface, 'ticket_redemptions');
    await queryInterface.sequelize.query(
      'DROP INDEX IF EXISTS ticket_redemptions_first_unique;'
    );
    await queryInterface.dropTable('ticket_redemptions');
  },
};
