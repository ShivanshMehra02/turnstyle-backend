// HMAC byte-equality test for the auth-gateway client signer.
//
// Reproduces the verification algorithm from
// services/auth-gateway/src/middlewares/hmac.ts inline (no import — that
// would couple our test to the other service's source layout). The
// algorithm is locked in docs/context/05-auth-identity-seam.md and any
// drift on either side is the kind of bug that takes a day to find,
// hence the explicit byte-equality assertion.
//
// We use a tiny stub server (not the auth-gateway.http.success mock —
// THAT mock uses verifyHmac internally and would just produce a
// circular pass) so we get the EXACT bytes the client puts on the
// wire. Re-serializing the body in the test would not catch a bug
// where the client serialized differently than it sent.
//
// Env vars are set in jest.setup.ts BEFORE @env is imported. We do
// override INTERNAL_ADMIN_HMAC_SECRET locally because the test pins
// the exact secret to assert against.

import { createHmac, timingSafeEqual } from 'node:crypto';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';

const SECRET = 'a'.repeat(64);
process.env.INTERNAL_ADMIN_HMAC_SECRET = SECRET;

import AuthGatewayClient from '@/clients/auth-gateway-client';

function verifyLikeAuthGateway(header: string, rawBody: Buffer, secret: string): boolean {
  const dot = header.indexOf('.');
  if (dot < 0) return false;
  const tsStr = header.slice(0, dot);
  const macHex = header.slice(dot + 1);
  const ts = Number(tsStr);
  if (!Number.isFinite(ts)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > 60) return false;

  const expected = createHmac('sha256', secret).update(`${tsStr}.`).update(rawBody).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(macHex, 'hex');
  } catch {
    return false;
  }
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

interface CapturedRequest {
  header: string | undefined;
  body: Buffer;
  path: string;
  method: string;
}

function startCaptureServer(): Promise<{
  url: string;
  next: () => Promise<CapturedRequest>;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const queue: CapturedRequest[] = [];
    const waiters: Array<(c: CapturedRequest) => void> = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const captured: CapturedRequest = {
          header: req.headers['x-turnstyle-auth'] as string | undefined,
          body: Buffer.concat(chunks),
          path: req.url || '',
          method: req.method || '',
        };
        if (waiters.length > 0) {
          waiters.shift()!(captured);
        } else {
          queue.push(captured);
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          sub: 'fake-sub',
          email: 'a@b.c',
          email_verified: false,
          kind: 'staff',
          status: 'active',
          groups: [],
        }));
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        next: () =>
          new Promise<CapturedRequest>((resolveCap) => {
            if (queue.length > 0) resolveCap(queue.shift()!);
            else waiters.push(resolveCap);
          }),
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

describe('AuthGatewayClient HMAC signing', () => {
  it('produces a header that auth-gateway requireHmac would accept', async () => {
    const cap = await startCaptureServer();
    try {
      const client = new AuthGatewayClient(cap.url, SECRET);
      const inFlight = client.adminCreateUser({
        sub: '11111111-1111-1111-1111-111111111111',
        email: 'staff@example.com',
        password: 'tmp_xyz',
        kind: 'staff',
        status: 'force_password_reset',
      });
      const captured = await cap.next();
      await inFlight;

      expect(captured.header).toBeDefined();
      expect(captured.method).toBe('POST');
      expect(captured.path).toBe('/_internal/admin/users');

      const ok = verifyLikeAuthGateway(captured.header!, captured.body, SECRET);
      expect(ok).toBe(true);
    } finally {
      await cap.close();
    }
  });

  it('rejects with the wrong secret (sanity check on the verifier)', async () => {
    const cap = await startCaptureServer();
    try {
      const client = new AuthGatewayClient(cap.url, SECRET);
      const inFlight = client.adminDisable('11111111-1111-1111-1111-111111111111');
      const captured = await cap.next();
      await inFlight;
      const ok = verifyLikeAuthGateway(captured.header!, captured.body, 'wrong-secret-xxxxxxxxxxxxxxxxxxxxxxxxx');
      expect(ok).toBe(false);
    } finally {
      await cap.close();
    }
  });
});
