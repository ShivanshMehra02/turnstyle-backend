'use strict';

// Idempotency keys table. Read+written INSIDE the same transaction as the
// mutating write — that's the whole point. A Redis cache cannot give that
// guarantee (Redis isn't in the txn), so we put the table in the same
// database as the data being mutated.
//
// Schema:
//   key            "<op>:<entity_id>:<attempt_n>" — orchestrator-generated
//   op             discriminator so a stale key from a different op can't
//                  collide with a fresh one (defense in depth)
//   request_hash   sha256 of the canonicalized request body. On replay
//                  with a DIFFERENT body we throw IdempotencyConflict —
//                  the caller is using the same key for two different
//                  payloads, which is a client bug.
//   response_json  the full response we returned the first time. Replays
//                  return this verbatim with `was_already_*=true`.
//
// No RLS — the key already encodes the op + entity, and replays can come
// from a different transaction context than the original write (e.g. a
// retry from a different worker process running as a different actor).

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('idempotency_keys', {
      key: {
        type: Sequelize.STRING(255),
        primaryKey: true,
        allowNull: false,
      },
      op: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      request_hash: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      response_json: {
        type: Sequelize.JSONB,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('NOW()'),
      },
    });
    await queryInterface.addIndex('idempotency_keys', ['op', 'created_at'], {
      name: 'idempotency_keys_op_created_idx',
    });
    // Owner-only access — application reads/writes use the row directly via
    // the model and rely on the primary key for isolation. We still grant
    // CRUD to nucleus_services so handlers (which run as that role inside
    // withTenantTxn / withOwnerTxn) can hit it.
    await queryInterface.sequelize.query(`
      GRANT SELECT, INSERT, UPDATE, DELETE ON idempotency_keys
        TO nucleus_services;
    `);
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('idempotency_keys', 'idempotency_keys_op_created_idx');
    await queryInterface.dropTable('idempotency_keys');
  },
};
