// Sequelize CLI config. Loaded by .sequelizerc.
//
// auth-gateway is the only service in the platform that connects via a
// single AUTH_DATABASE_URL rather than discrete DB_HOST/DB_NAME/etc.
// fields. That's deliberate: this service is the vendor boundary, and
// the URL form keeps the env contract identical to what real Cognito
// equivalents (or any future managed alternative) would expose. The
// `use_env_variable` form tells sequelize-cli to read the URL straight
// from the environment instead of expanding individual fields.
//
// Why this is a `.js` file and not `.ts`: sequelize-cli loads the
// config synchronously without going through ts-node. The rest of the
// runtime is TypeScript, but this one file is the bridge to the CLI.
require('dotenv').config();

const common = {
  use_env_variable: 'AUTH_DATABASE_URL',
  dialect: 'postgres',
  logging: false,
};

module.exports = {
  development: common,
  test: common,
  production: common,
};
