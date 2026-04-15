// Outbound mailer interface. The dev implementation just logs; in
// prod this is SES (or whatever transactional email service the
// "real Cognito" swap brings with it). The interface stays the same
// either way so the route handlers don't care which one is wired in.
import logger from './logger';

export interface Mailer {
  sendPasswordReset(args: { email: string; token: string }): Promise<void>;
}

class DevMailer implements Mailer {
  async sendPasswordReset(args: {
    email: string;
    token: string;
  }): Promise<void> {
    // Dev-only: log the full token so the forgot-password flow is
    // usable end-to-end from the logs (no real mailer wired in). In
    // production we only log a preview to keep the secret out of logs.
    const isProd = process.env.NODE_ENV === 'production';
    logger.info(
      {
        evt: 'mailer.dev_send',
        kind: 'password_reset',
        email: args.email,
        ...(isProd
          ? { token_preview: args.token.slice(0, 8) }
          : { token: args.token }),
      },
      'dev mailer would send password-reset email',
    );
  }
}

let mailerImpl: Mailer = new DevMailer();

export function getMailer(): Mailer {
  return mailerImpl;
}

// Test seam — lets a unit test inject a spy without monkey-patching.
export function setMailer(impl: Mailer): void {
  mailerImpl = impl;
}

export function resetMailer(): void {
  mailerImpl = new DevMailer();
}
