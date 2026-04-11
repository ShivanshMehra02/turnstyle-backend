import pino from 'pino';
import env from '@env';

const logger = pino({
  name: 'identity-core',
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
});

export default logger;
