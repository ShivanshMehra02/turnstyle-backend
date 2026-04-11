// Thin HTTP client for the auth-gateway internal admin API.
//
// Direction is locked: identity-core → auth-gateway, never the
// reverse. Reversing it collapses the vendor boundary — auth-gateway
// is the Cognito stand-in and Cognito does not know about your
// tenants. See backend/docs/context/05-auth-identity-seam.md.
//
// Wire format: each request carries an X-Turnstyle-Auth header of
// the form `${timestamp}.${hmac_sha256_hex(${timestamp}.${raw_body},
// secret)}`. The body is the JSON we POST verbatim — the HMAC is
// computed over those exact bytes, so we serialize once and use that
// same buffer for both the MAC and the request body.
//
// Failure modes:
//   - Network failure              → AuthGatewayUnavailable
//   - Non-2xx with parseable body  → AuthGatewayError(status, body)
//   - Non-2xx with garbage body    → AuthGatewayError(status, raw)
//
// Callers (the IdentityService handlers, once they exist) follow
// the rollback rule documented in 05-auth-identity-seam.md: commit
// the identity-core row first, then call this client. On failure,
// mark provisioning_status='failed' on the local row — do NOT roll
// back. The reconciler retries from there.
import { createHmac } from 'node:crypto';
import env from '../config/env';

export class AuthGatewayError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
  ) {
    super(`auth-gateway returned ${status}`);
  }
}

export class AuthGatewayUnavailable extends Error {
  constructor(public readonly cause: unknown) {
    super('auth-gateway unreachable');
  }
}

export interface AdminCreateUserInput {
  sub: string;
  email: string;
  password: string;
  kind: 'staff' | 'buyer';
  status?: 'active' | 'disabled' | 'force_password_reset';
  groups?: string[];
  email_verified?: boolean;
}

export interface AdminPatchUserInput {
  status?: 'active' | 'disabled' | 'force_password_reset';
  groups?: string[];
  email_verified?: boolean;
  kind?: 'staff' | 'buyer';
  email?: string;
}

export interface AdminUserView {
  sub: string;
  email: string;
  email_verified: boolean;
  kind: 'staff' | 'buyer';
  status: 'active' | 'disabled' | 'force_password_reset';
  groups: string[];
}

export class AuthGatewayClient {
  // baseUrl/secret default to LIVE process.env lookup so integration
  // tests can flip AUTH_GATEWAY_URL after constructing the default
  // client (the deps DI shim creates one at first getDeps() call). In
  // production both reads resolve to the same env-validated value via
  // env.AUTH_GATEWAY_URL on first import; the live lookup is just a
  // safety hatch for the test mocks.
  constructor(
    baseUrl?: string,
    secret?: string,
  ) {
    this._baseUrl = baseUrl;
    this._secret = secret;
  }
  private readonly _baseUrl: string | undefined;
  private readonly _secret: string | undefined;
  private get baseUrl(): string {
    return this._baseUrl ?? process.env.AUTH_GATEWAY_URL ?? env.AUTH_GATEWAY_URL;
  }
  private get secret(): string {
    return (
      this._secret ??
      process.env.INTERNAL_ADMIN_HMAC_SECRET ??
      env.INTERNAL_ADMIN_HMAC_SECRET
    );
  }

  adminCreateUser(input: AdminCreateUserInput): Promise<AdminUserView> {
    return this.send<AdminUserView>('POST', '/_internal/admin/users', input);
  }

  adminPatchUser(
    sub: string,
    patch: AdminPatchUserInput,
  ): Promise<AdminUserView> {
    return this.send<AdminUserView>(
      'PATCH',
      `/_internal/admin/users/${encodeURIComponent(sub)}`,
      patch,
    );
  }

  adminSetPassword(sub: string, password: string): Promise<AdminUserView> {
    return this.send<AdminUserView>(
      'POST',
      `/_internal/admin/users/${encodeURIComponent(sub)}/password`,
      { password },
    );
  }

  adminDisable(sub: string): Promise<AdminUserView> {
    return this.send<AdminUserView>(
      'POST',
      `/_internal/admin/users/${encodeURIComponent(sub)}/disable`,
      {},
    );
  }

  adminEnable(sub: string): Promise<AdminUserView> {
    return this.send<AdminUserView>(
      'POST',
      `/_internal/admin/users/${encodeURIComponent(sub)}/enable`,
      {},
    );
  }

  async adminDelete(sub: string): Promise<void> {
    await this.send<void>(
      'DELETE',
      `/_internal/admin/users/${encodeURIComponent(sub)}`,
      {},
    );
  }

  private async send<T>(
    method: string,
    path: string,
    body: unknown,
  ): Promise<T> {
    const raw = Buffer.from(JSON.stringify(body));
    const ts = Math.floor(Date.now() / 1000).toString();
    const mac = createHmac('sha256', this.secret)
      .update(`${ts}.`)
      .update(raw)
      .digest('hex');

    let response: Response;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      env.AUTH_GATEWAY_TIMEOUT_MS,
    );
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-turnstyle-auth': `${ts}.${mac}`,
        },
        body: raw,
        signal: controller.signal,
      });
    } catch (cause) {
      throw new AuthGatewayUnavailable(cause);
    } finally {
      clearTimeout(timeout);
    }

    if (response.status === 204) return undefined as T;

    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // leave as raw text
    }

    if (response.status >= 200 && response.status < 300) {
      return parsed as T;
    }
    throw new AuthGatewayError(response.status, parsed);
  }
}

export default AuthGatewayClient;
