// Wire-level contract test for the VenueQueryService client. Boots the
// fake receiver (from tests/helpers/fake-sync-receiver.ts), points the
// client at it via BOX_OFFICE_GRPC_URL, and round-trips the
// IsSectionInUse RPC to confirm:
//   * snake_case field names flow end-to-end (keepCase alignment)
//   * the fake's setSectionInUse knob flips the response
//   * the call is recorded with method='IsSectionInUse'
//   * UNAVAILABLE surfaces as a thrown error (not swallowed)
//
// This guards both the proto loading symmetry (box-office server proto
// vs identity-core client proto) and the fake's usefulness for any
// future updateSection/deleteSection integration test.

import { startFakeReceiver, type FakeReceiver } from '../helpers/fake-sync-receiver';
import {
  isSectionInUse,
  closeVenueQueryClients,
} from '@/grpc/clients/venue-query.client';

describe('VenueQueryService client ↔ fake receiver', () => {
  let fake: FakeReceiver;
  let priorUrl: string | undefined;

  beforeEach(async () => {
    fake = await startFakeReceiver({ kind: 'always-ok' });
    priorUrl = process.env.BOX_OFFICE_GRPC_URL;
    process.env.BOX_OFFICE_GRPC_URL = fake.url;
    closeVenueQueryClients(); // drop any cached client pointing at the old URL
  });

  afterEach(async () => {
    closeVenueQueryClients();
    await fake.shutdown();
    if (priorUrl === undefined) delete process.env.BOX_OFFICE_GRPC_URL;
    else process.env.BOX_OFFICE_GRPC_URL = priorUrl;
  });

  it('defaults to in_use=false and records the call', async () => {
    const result = await isSectionInUse('00000000-0000-0000-0000-000000000001');
    expect(result).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.method).toBe('IsSectionInUse');
    expect(fake.calls[0]!.request.section_id).toBe(
      '00000000-0000-0000-0000-000000000001',
    );
  });

  it('returns in_use=true when the fake is flipped', async () => {
    fake.setSectionInUse(true);
    const result = await isSectionInUse('00000000-0000-0000-0000-000000000002');
    expect(result).toBe(true);
  });

  it('surfaces transport failure as a thrown error', async () => {
    fake.setBehavior({ kind: 'always-fail' });
    await expect(
      isSectionInUse('00000000-0000-0000-0000-000000000003'),
    ).rejects.toThrow();
  });
});
