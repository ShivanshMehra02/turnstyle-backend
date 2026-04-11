// Unit-level coverage of the projection version stamping. The
// integration counterpart (sync-version-guard.integration.test.ts)
// drives the worker against a live receiver and asserts the call shape
// after a v0→v1 cycle. This file is the cheaper test: it catches a
// drift in the projection builder via a stub gRPC client without
// going through the worker, the DB, or the proto loader.
//
// We construct a fresh in-process gRPC server (the same engine that
// backs tests/mocks/) and feed `syncTenant` three fabricated payloads
// with versions 0, 1, then 0. The receiver records every call. We
// assert:
//
//   - the projection's `tenant.version` matches what the caller passed
//     (the client trusts its caller; the worker is responsible for
//     reading the live row)
//   - none of the calls drop the field or cast it to a string
//   - calls are sequenced (no reordering by the client)

import { startMock, type SyncMock } from '../mocks/_grpc-engine';

let mock: SyncMock;

beforeAll(async () => {
  mock = await startMock('support-core', 'success');
});

afterAll(async () => {
  await mock.stop();
});

describe('syncTenant projection version stamping', () => {
  it('passes the caller-supplied version through to the wire payload, in order', async () => {
    const { syncTenant } = await import('@/grpc/clients/sync.client');

    const ctx = {
      tenant_id: 'tnt-1',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: 'k',
    };

    const fixed = new Date('2026-04-08T00:00:00Z');
    const before = mock.calls.length;

    await syncTenant('support-core', ctx, {
      id: 'tnt-1',
      name: 'V',
      slug: 'v',
      status: 'active',
      version: 0,
      updated_at: fixed,
    });
    await syncTenant('support-core', ctx, {
      id: 'tnt-1',
      name: 'V',
      slug: 'v',
      status: 'active',
      version: 1,
      updated_at: fixed,
    });
    await syncTenant('support-core', ctx, {
      id: 'tnt-1',
      name: 'V',
      slug: 'v',
      status: 'active',
      version: 0,
      updated_at: fixed,
    });

    const ours = mock.calls.slice(before).filter((c) => c.method === 'SyncTenant');
    expect(ours).toHaveLength(3);
    expect(ours[0]!.request.tenant.version).toBe(0);
    expect(ours[1]!.request.tenant.version).toBe(1);
    expect(ours[2]!.request.tenant.version).toBe(0);

    // version is a number, not a string. The proto-loader is
    // configured with `longs: Number` for this exact reason.
    for (const c of ours) {
      expect(typeof c.request.tenant.version).toBe('number');
      expect(c.request.tenant.tenant_id).toBe('tnt-1');
      expect(c.request.tenant.display_name).toBe('V');
      expect(c.request.tenant.status).toBe('active');
    }
  });
});
