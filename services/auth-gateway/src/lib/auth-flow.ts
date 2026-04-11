// Shared sign-in / refresh / sign-out core. Both wire surfaces (the
// legacy /auth/* routes from the init pass and the /v1/* routes that
// the e2e helpers expect) call into here so the failed-attempts
// lockout, the cross-kind refusal, and the session-row bookkeeping
// live in exactly one place.
//
// Every error path in here throws a Cognito-shaped AuthError. Routes
// translate the result into whatever response shape they expose.
import { NotAuthorized, TooManyRequests } from './errors';
import { verifyPassword } from './passwords';
import {
  REFRESH_TOKEN_TTL_SECONDS,
  mintRefreshToken,
  sha256Hex,
  signAccessToken,
} from './tokens';
import sequelize from '../db/sequelize';
import Session from '../models/session.model';
import User from '../models/user.model';

const FAIL_LOCK_THRESHOLD = 5;
const FAIL_LOCK_DURATION_MS = 15 * 60 * 1000;

export interface SignInInput {
  email: string;
  password: string;
  kind: 'staff' | 'buyer';
  device_label?: string;
  user_agent?: string;
  ip?: string;
}

export interface SignInResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  tokenType: 'Bearer';
  sub: string;
}

export async function signInCore(input: SignInInput): Promise<SignInResult> {
  const user = await User.findOne({ where: { email: input.email } });
  // Generic failure: bad email, wrong kind, locked, disabled, or
  // bad password all collapse to the same error. No enumeration.
  if (!user) throw NotAuthorized();
  if (user.kind !== input.kind) throw NotAuthorized();
  if (user.status === 'disabled') throw NotAuthorized();
  if (user.locked_until && user.locked_until > new Date()) {
    throw TooManyRequests();
  }

  const ok = await verifyPassword(user.password_hash, input.password);
  if (!ok) {
    const next_attempts = user.failed_attempts + 1;
    const update: Partial<User> = { failed_attempts: next_attempts };
    if (next_attempts >= FAIL_LOCK_THRESHOLD) {
      update.locked_until = new Date(Date.now() + FAIL_LOCK_DURATION_MS);
    }
    await user.update(update);
    throw NotAuthorized();
  }

  if (user.status === 'force_password_reset') {
    // Caller must run the reset flow first. Surfaced as NotAuthorized
    // to keep the error surface tight.
    throw NotAuthorized('Password reset required.');
  }

  await user.update({
    failed_attempts: 0,
    locked_until: null as never,
    last_sign_in_at: new Date(),
  });

  const access = await signAccessToken({
    sub: user.sub,
    groups: user.groups ?? [],
    kind: user.kind,
  });
  const refresh = mintRefreshToken();
  await Session.create({
    user_sub: user.sub,
    refresh_token_hash: refresh.hash,
    device_label: input.device_label,
    user_agent: input.user_agent,
    ip: input.ip,
    expires_at: refresh.expiresAt,
  });

  return {
    accessToken: access.token,
    refreshToken: refresh.plaintext,
    expiresIn: access.expiresIn,
    refreshExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
    tokenType: 'Bearer',
    sub: user.sub,
  };
}

export interface RefreshResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  tokenType: 'Bearer';
}

export async function refreshCore(refreshToken: string): Promise<RefreshResult> {
  const hash = sha256Hex(refreshToken);
  return sequelize.transaction(async (tx) => {
    const session = await Session.findOne({
      where: { refresh_token_hash: hash },
      transaction: tx,
    });
    if (!session) throw NotAuthorized('Refresh token not recognized.');
    if (session.revoked_at) throw NotAuthorized('Refresh token revoked.');
    if (session.expires_at < new Date()) {
      throw NotAuthorized('Refresh token expired.');
    }
    const user = await User.findByPk(session.user_sub, { transaction: tx });
    if (!user || user.status !== 'active') throw NotAuthorized();

    await session.destroy({ transaction: tx });
    const next_refresh = mintRefreshToken();
    await Session.create(
      {
        user_sub: user.sub,
        refresh_token_hash: next_refresh.hash,
        device_label: session.device_label,
        user_agent: session.user_agent,
        ip: session.ip,
        expires_at: next_refresh.expiresAt,
      },
      { transaction: tx },
    );

    const access = await signAccessToken({
      sub: user.sub,
      groups: user.groups ?? [],
      kind: user.kind,
    });
    return {
      accessToken: access.token,
      refreshToken: next_refresh.plaintext,
      expiresIn: access.expiresIn,
      refreshExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
      tokenType: 'Bearer',
    };
  });
}

export async function signOutCore(refreshToken: string): Promise<void> {
  const hash = sha256Hex(refreshToken);
  await Session.update(
    { revoked_at: new Date() },
    { where: { refresh_token_hash: hash, revoked_at: null as never } },
  );
}
