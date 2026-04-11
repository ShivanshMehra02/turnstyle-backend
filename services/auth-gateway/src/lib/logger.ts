// Pino instance with aggressive redaction. Anything that could leak a
// credential, a JWT signing key, or the internal HMAC secret is hidden
// before it reaches stdout. Defence in depth — the actual rule is
// "don't log these in the first place" — but the redact list catches
// the inevitable lapse.
import pino from 'pino';
import env from '../config/env';

const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'password',
      'password_hash',
      'refresh_token',
      'private_pem',
      'JWT_PRIVATE_KEY_PEM',
      'INTERNAL_ADMIN_HMAC_SECRET',
      'req.headers.authorization',
      'req.headers["x-turnstyle-auth"]',
    ],
    censor: '[REDACTED]',
  },
});

export default logger;
