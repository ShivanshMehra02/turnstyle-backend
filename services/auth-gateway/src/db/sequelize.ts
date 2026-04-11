// Sequelize instance bootstrap. Mirrors the pattern in identity-core
// and fulfillment-core: a single shared Sequelize instance, models
// registered from the barrel, no per-request connection management.
//
// auth-gateway is the only service in the platform that uses
// `useEnvVariable: 'AUTH_DATABASE_URL'` instead of discrete fields.
// See src/config/sequelize.js for the rationale.
import { Sequelize } from 'sequelize-typescript';
import env from '../config/env';
import { JwksKey, PasswordResetToken, Session, User } from '../models';

const sequelize = new Sequelize(env.AUTH_DATABASE_URL, {
  dialect: 'postgres',
  logging: false,
  models: [User, Session, JwksKey, PasswordResetToken],
  define: {
    underscored: true,
  },
});

export default sequelize;
