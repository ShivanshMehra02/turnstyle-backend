// Mock counterparty for auth-gateway's /_internal/admin/users surface —
// success variant. Implements the same wire shape and HMAC verification
// as the real middleware (services/auth-gateway/src/middlewares/hmac.ts):
//
//   - X-Turnstyle-Auth: `${ts}.${hex(hmac_sha256(`${ts}.${raw_body}`,
//     INTERNAL_ADMIN_HMAC_SECRET))}`
//   - 60-second skew window
//   - HMAC computed over the RAW body bytes, not the parsed JSON
//
// Per-sub idempotency: tracking `(sub, sha256(body))`.
//   - Same sub posts the same body  → 200 (idempotent replay)
//   - Same sub posts a DIFFERENT body → 409
// This mirrors the prod auth-gateway's behavior closely enough for the
// commit-first replay tests to be load-bearing.
//
// Uses Node's built-in `http.createServer` so we don't pull express
// into the test bundle. The route table is small (5 entries) and the
// surface is fixed by the IdentityService chain — adding routes here
// without first updating auth-gateway is wrong by construction.

import { createServer, IncomingMessage, ServerResponse, Server } from 'node:http';
import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { AddressInfo } from 'node:net';

const SKEW_SECONDS = 60;
const DEFAULT_SECRET = 'test-secret-test-secret-test-secret-test'; // ≥32 chars

export interface CapturedCall {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: any;
  status: number;
}

export interface AuthGatewayMock {
  port: number;
  url: string;
  secret: string;
  calls: CapturedCall[];
  stop(): Promise<void>;
}

interface SeenEntry {
  bodyHash: string;
  view: any;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function reject(res: ServerResponse, status: number, body: object): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

function ok(res: ServerResponse, view: object): void {
  res.statusCode = 200;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(view));
}

function created(res: ServerResponse, view: object): void {
  res.statusCode = 201;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(view));
}

function noContent(res: ServerResponse): void {
  res.statusCode = 204;
  res.end();
}

function verifyHmac(
  secret: string,
  header: string | undefined,
  rawBody: Buffer,
): { ok: true } | { ok: false; reason: string } {
  if (!header) return { ok: false, reason: 'missing header' };
  const dot = header.indexOf('.');
  if (dot < 0) return { ok: false, reason: 'malformed header' };
  const tsStr = header.slice(0, dot);
  const macHex = header.slice(dot + 1);
  const ts = Number(tsStr);
  if (!Number.isFinite(ts)) return { ok: false, reason: 'malformed timestamp' };
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > SKEW_SECONDS) return { ok: false, reason: 'stale timestamp' };

  const expected = createHmac('sha256', secret)
    .update(`${tsStr}.`)
    .update(rawBody)
    .digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(macHex, 'hex');
  } catch {
    return { ok: false, reason: 'malformed mac' };
  }
  if (provided.length !== expected.length) return { ok: false, reason: 'mac length' };
  if (!timingSafeEqual(provided, expected)) return { ok: false, reason: 'mac mismatch' };
  return { ok: true };
}

function viewFor(sub: string, body: any, kindFallback: 'staff' | 'buyer' = 'staff'): any {
  return {
    sub,
    email: body?.email ?? `${sub}@x.example`,
    email_verified: body?.email_verified ?? false,
    kind: body?.kind ?? kindFallback,
    status: body?.status ?? 'active',
    groups: body?.groups ?? [],
  };
}

export interface AuthGatewayMockOptions {
  /** Override the HMAC secret. Defaults to DEFAULT_SECRET. */
  secret?: string;
}

export async function startAuthGatewayMockSuccess(
  opts: AuthGatewayMockOptions = {},
): Promise<AuthGatewayMock> {
  const secret = opts.secret ?? DEFAULT_SECRET;
  const calls: CapturedCall[] = [];
  // sub → most-recent (bodyHash, view) entry. Replay returns the
  // captured view; conflict returns 409.
  const seen = new Map<string, SeenEntry>();

  const server: Server = createServer(async (req, res) => {
    const raw = await readBody(req);
    const headers = req.headers as Record<string, string>;
    const verdict = verifyHmac(secret, headers['x-turnstyle-auth'], raw);
    if (!verdict.ok) {
      const status = 401;
      calls.push({
        method: req.method ?? 'UNKNOWN',
        path: req.url ?? '',
        headers,
        body: tryParse(raw),
        status,
      });
      return reject(res, status, {
        __type: 'NotAuthorizedException',
        message: 'Internal admin authentication failed.',
      });
    }
    const body = tryParse(raw);
    const url = req.url ?? '';
    const method = (req.method ?? 'GET').toUpperCase();
    let status = 200;

    try {
      // POST /_internal/admin/users
      if (method === 'POST' && url === '/_internal/admin/users') {
        const sub = String(body?.sub ?? '');
        if (!sub) {
          status = 400;
          return reject(res, status, { error: 'missing sub' });
        }
        const bodyHash = createHash('sha256').update(raw).digest('hex');
        const prior = seen.get(sub);
        if (prior) {
          if (prior.bodyHash === bodyHash) {
            status = 200;
            return ok(res, prior.view);
          }
          status = 409;
          return reject(res, status, { error: 'conflict', sub });
        }
        const view = viewFor(sub, body);
        seen.set(sub, { bodyHash, view });
        status = 201;
        return created(res, view);
      }

      // PATCH /_internal/admin/users/:sub
      const patchMatch = url.match(/^\/_internal\/admin\/users\/([^/]+)$/);
      if (method === 'PATCH' && patchMatch) {
        const sub = decodeURIComponent(patchMatch[1]!);
        return ok(res, viewFor(sub, body));
      }

      // POST /_internal/admin/users/:sub/disable
      const disableMatch = url.match(/^\/_internal\/admin\/users\/([^/]+)\/disable$/);
      if (method === 'POST' && disableMatch) {
        const sub = decodeURIComponent(disableMatch[1]!);
        return ok(res, { ...viewFor(sub, {}), status: 'disabled' });
      }

      // POST /_internal/admin/users/:sub/enable
      const enableMatch = url.match(/^\/_internal\/admin\/users\/([^/]+)\/enable$/);
      if (method === 'POST' && enableMatch) {
        const sub = decodeURIComponent(enableMatch[1]!);
        return ok(res, { ...viewFor(sub, {}), status: 'active' });
      }

      // POST /_internal/admin/users/:sub/password
      const passwordMatch = url.match(/^\/_internal\/admin\/users\/([^/]+)\/password$/);
      if (method === 'POST' && passwordMatch) {
        const sub = decodeURIComponent(passwordMatch[1]!);
        return ok(res, viewFor(sub, {}));
      }

      // DELETE /_internal/admin/users/:sub
      const deleteMatch = url.match(/^\/_internal\/admin\/users\/([^/]+)$/);
      if (method === 'DELETE' && deleteMatch) {
        const sub = decodeURIComponent(deleteMatch[1]!);
        seen.delete(sub);
        status = 204;
        return noContent(res);
      }

      status = 404;
      return reject(res, status, { error: 'not found', method, url });
    } finally {
      calls.push({ method, path: url, headers, body, status });
    }
  });

  await new Promise<void>((resolve, reject_) => {
    server.listen(0, '127.0.0.1', () => resolve());
    server.on('error', reject_);
  });
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;

  const previousUrl = process.env.AUTH_GATEWAY_URL;
  const previousSecret = process.env.INTERNAL_ADMIN_HMAC_SECRET;
  process.env.AUTH_GATEWAY_URL = url;
  process.env.INTERNAL_ADMIN_HMAC_SECRET = secret;

  return {
    port,
    url,
    secret,
    calls,
    async stop() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (previousUrl === undefined) delete process.env.AUTH_GATEWAY_URL;
      else process.env.AUTH_GATEWAY_URL = previousUrl;
      if (previousSecret === undefined) delete process.env.INTERNAL_ADMIN_HMAC_SECRET;
      else process.env.INTERNAL_ADMIN_HMAC_SECRET = previousSecret;
    },
  };
}

function tryParse(raw: Buffer): any {
  if (raw.length === 0) return undefined;
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    return raw.toString('utf8');
  }
}
