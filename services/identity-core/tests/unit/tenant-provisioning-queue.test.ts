const add = jest.fn();
const getJob = jest.fn();
const close = jest.fn();
const on = jest.fn();
const quit = jest.fn();

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({
    add,
    getJob,
    close,
  })),
  Worker: jest.fn().mockImplementation(() => ({
    on,
    close,
  })),
}));

jest.mock('ioredis', () =>
  jest.fn().mockImplementation(() => ({
    quit,
  })),
);

describe('enqueueTenantProvisioning', () => {
  beforeEach(() => {
    jest.resetModules();
    add.mockReset().mockResolvedValue(undefined);
    getJob.mockReset().mockResolvedValue(null);
    close.mockReset().mockResolvedValue(undefined);
    on.mockReset();
    quit.mockReset().mockResolvedValue(undefined);
  });

  it('replaces a completed or failed job id before re-enqueueing', async () => {
    const remove = jest.fn().mockResolvedValue(undefined);
    getJob.mockResolvedValue({
      getState: jest.fn().mockResolvedValue('failed'),
      remove,
    });

    const { enqueueTenantProvisioning } = await import('@/workers/queue');
    await enqueueTenantProvisioning({
      tenant_id: 'aaaaaaaa-0000-0000-0000-000000000001',
      tenant_version: 3,
      correlation_id: 'reconciler',
    });

    expect(remove).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith(
      'tenant:aaaaaaaa-0000-0000-0000-000000000001:v3',
      {
        tenant_id: 'aaaaaaaa-0000-0000-0000-000000000001',
        tenant_version: 3,
        correlation_id: 'reconciler',
      },
      expect.objectContaining({
        jobId: 'tenant:aaaaaaaa-0000-0000-0000-000000000001:v3',
      }),
    );
  });

  it('keeps active or queued tenant jobs deduped', async () => {
    getJob.mockResolvedValue({
      getState: jest.fn().mockResolvedValue('waiting'),
      remove: jest.fn(),
    });

    const { enqueueTenantProvisioning } = await import('@/workers/queue');
    await enqueueTenantProvisioning({
      tenant_id: 'bbbbbbbb-0000-0000-0000-000000000001',
      tenant_version: 1,
      correlation_id: 'reconciler',
    });

    expect(add).not.toHaveBeenCalled();
  });
});
