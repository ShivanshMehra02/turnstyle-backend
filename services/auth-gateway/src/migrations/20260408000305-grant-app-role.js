'use strict';

// Grant the runtime role (auth_gateway_app) read/write on every table
// the owner role created. Without this, Sequelize.authenticate()
// succeeds but the first SELECT throws "permission denied".
//
// We also set DEFAULT PRIVILEGES so any future migrations adding new
// tables don't require a follow-up grant migration. Bootstrap
// previously fixed this by hand-running GRANTs in the live DB; this
// migration folds the fix into the schema so it survives `make nuke`.
//
// Role names are hardcoded — auth-gateway is the only service that
// uses these roles and the migration is auth-gateway-private.

module.exports = {
  async up(queryInterface) {
    const sql = [
      `GRANT USAGE ON SCHEMA public TO auth_gateway_app`,
      `GRANT SELECT, INSERT, UPDATE, DELETE
         ON ALL TABLES IN SCHEMA public TO auth_gateway_app`,
      `GRANT USAGE, SELECT
         ON ALL SEQUENCES IN SCHEMA public TO auth_gateway_app`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE auth_gateway_owner IN SCHEMA public
         GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auth_gateway_app`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE auth_gateway_owner IN SCHEMA public
         GRANT USAGE, SELECT ON SEQUENCES TO auth_gateway_app`,
    ];
    for (const stmt of sql) {
      await queryInterface.sequelize.query(stmt);
    }
  },

  async down(queryInterface) {
    const sql = [
      `ALTER DEFAULT PRIVILEGES FOR ROLE auth_gateway_owner IN SCHEMA public
         REVOKE USAGE, SELECT ON SEQUENCES FROM auth_gateway_app`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE auth_gateway_owner IN SCHEMA public
         REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM auth_gateway_app`,
      `REVOKE USAGE, SELECT
         ON ALL SEQUENCES IN SCHEMA public FROM auth_gateway_app`,
      `REVOKE SELECT, INSERT, UPDATE, DELETE
         ON ALL TABLES IN SCHEMA public FROM auth_gateway_app`,
      `REVOKE USAGE ON SCHEMA public FROM auth_gateway_app`,
    ];
    for (const stmt of sql) {
      await queryInterface.sequelize.query(stmt);
    }
  },
};
