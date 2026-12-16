import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { serviceHarness, edge, json } from './helpers/service-harness.mjs';

const path = '/services/data/v66.0/sobjects/Lead/describe';
const identityPath = '/services/oauth2/userinfo';
let h, provider, quota, queue, response;
beforeAll(async () => {
  h = await serviceHarness();
  provider =
    await import('../../artifacts/api-server/src/lib/salesforce-provider.ts');
  quota =
    await import('../../artifacts/api-server/src/lib/salesforce-quota.ts');
  ({ queueCrmSync: queue } =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-store.ts'));
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  edge.now = new Date().getTime();
  response = () => json([{ errorCode: 'REQUEST_LIMIT_EXCEEDED' }], 403);
  edge.proxy.mockReset();
  edge.proxy.mockImplementation(async () => response());
  await h.sql('TRUNCATE glyph_salesforce_crm_sync');
});
const request = () => provider.readSalesforceResource(path);
test.each(['read', 'activity', 'conversion', 'status'])(
  'a proxy redirect rejection stops %s without replay or a false daily quota hold',
  async (operation) => {
    response = () =>
      json(
        {
          error: {
            message:
              'The provider answered with a redirect, which the proxy does not follow. The provider may have acted.',
          },
        },
        403,
      );
    const operations = {
      read: () => provider.readSalesforceResource(identityPath),
      activity: () => provider.createSalesforceActivity({ Subject: 'fixture' }),
      conversion: () =>
        provider.salesforceAction(
          '/services/data/v66.0/actions/standard/convertLead',
          { inputs: [] },
        ),
      status: () =>
        provider.updateSalesforceLeadStatus(
          '00Q000000000001AAA',
          'Contacted',
          '2026-11-27T12:00:00Z',
        ),
    };
    await expect(operations[operation]()).rejects.toMatchObject({
      code: 'connection_redirected',
    });
    expect(edge.proxy).toHaveBeenCalledTimes(1);
    expect((await held()).every((row) => row.error_code === null)).toBe(true);
  },
);
test.each([
  'https://connect-flow-3312.my.salesforce.com/services/data/v66.0/limits',
  'https://na24.salesforce.com/services/data/v66.0/limits',
  '//na24.salesforce.com/services/data/v66.0/limits',
  '/services/../../other',
  '/services/%2e%2e/other',
  '/services/data\\other',
  '/services/data/v66.0/limits#fragment',
])(
  'rejects a non-relative or escaping Salesforce target: %s',
  async (target) => {
    await expect(provider.readSalesforceResource(target)).rejects.toMatchObject(
      { code: 'invalid_salesforce_path' },
    );
    expect(edge.proxy).not.toHaveBeenCalled();
    expect(await held()).toHaveLength(0);
  },
);
test('all Salesforce transport entrypoints leave the destination domain to the managed connection', async () => {
  response = () => json({});
  await provider.readSalesforceResource(path);
  await provider.salesforceRequest(identityPath);
  await provider.salesforceAction(
    '/services/data/v66.0/actions/standard/convertLead',
    { inputs: [] },
  );
  response = () => new Response(null, { status: 204 });
  await provider.updateSalesforceLeadStatus(
    '00Q000000000001AAA',
    'Contacted',
    '2026-11-27T12:00:00Z',
  );
  expect(
    edge.proxy.mock.calls.map(([connector, target, init]) => ({
      connector,
      target,
      method: init.method,
      host: init.headers?.Host,
      authorization: init.headers?.Authorization,
    })),
  ).toEqual([
    { connector: 'salesforce', target: path, method: 'GET' },
    { connector: 'salesforce', target: identityPath, method: 'GET' },
    {
      connector: 'salesforce',
      target: '/services/data/v66.0/actions/standard/convertLead',
      method: 'POST',
    },
    {
      connector: 'salesforce',
      target: '/services/data/v66.0/sobjects/Lead/00Q000000000001AAA',
      method: 'PATCH',
    },
  ]);
});
async function held() {
  return (
    await h.sql(
      'SELECT error_code,next_at FROM glyph_salesforce_crm_sync ORDER BY object_type',
    )
  ).rows;
}
test('403 daily quota persists one shared hold for reads, identity, writes and manual refresh', async () => {
  await expect(request()).rejects.toMatchObject({
    code: 'rate_limited',
    retryAfter: 900,
  });
  expect(await held()).toHaveLength(2);
  expect(
    (await held()).every((row) => row.error_code === 'rate_limited:900'),
  ).toBe(true);
  await expect(
    provider.readSalesforceResource(identityPath),
  ).rejects.toMatchObject({ code: 'rate_limited' });
  await expect(
    provider.createSalesforceActivity({ Subject: 'fixture' }),
  ).rejects.toMatchObject({ code: 'rate_limited' });
  await expect(
    provider.updateSalesforceLeadStatus(
      '00Q000000000001AAA',
      'Contacted',
      '2026-11-27T12:00:00Z',
    ),
  ).rejects.toMatchObject({ code: 'rate_limited' });
  expect(await queue()).toEqual({ requested: false });
  expect(edge.proxy).toHaveBeenCalledTimes(1);
});
test('backoff increases after unsuccessful recovery and only data success resets it', async () => {
  await expect(request()).rejects.toMatchObject({ retryAfter: 900 });
  edge.now += 900_001;
  response = () => json({});
  await provider.readSalesforceResource(identityPath);
  expect((await held())[0].error_code).toBe('rate_limited:900');
  response = () => json([{ errorCode: 'REQUEST_LIMIT_EXCEEDED' }], 403);
  await expect(request()).rejects.toMatchObject({ retryAfter: 1800 });
  edge.now += 1_800_001;
  response = () => json({});
  await request();
  expect((await held()).every((row) => row.error_code === null)).toBe(true);
  response = () => json([{ errorCode: 'REQUEST_LIMIT_EXCEEDED' }], 403);
  await expect(request()).rejects.toMatchObject({ retryAfter: 900 });
});
test('overlapping requests get only one recovery probe across durable checkpoints', async () => {
  await expect(request()).rejects.toMatchObject({ code: 'rate_limited' });
  edge.now += 900_001;
  let release;
  let started;
  const waiting = new Promise((resolve) => {
    started = resolve;
  });
  edge.proxy.mockImplementationOnce(() => {
    started();
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  const probe = request();
  await waiting;
  await expect(request()).rejects.toMatchObject({ code: 'rate_limited' });
  await expect(quota.beginSalesforceRequest(true)).rejects.toMatchObject({
    code: 'rate_limited',
  });
  release(json({}));
  await probe;
  expect(edge.proxy).toHaveBeenCalledTimes(2);
  response = () => json({});
  await request();
  expect(edge.proxy).toHaveBeenCalledTimes(3);
});
test.each([null, '', 'bad', '-10'])(
  '429 missing or invalid Retry-After uses a real 60 second hold: %s',
  async (header) => {
    response = () =>
      json([], 429, header === null ? {} : { 'retry-after': header });
    await expect(request()).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfter: 60,
    });
    await expect(request()).rejects.toMatchObject({ retryAfter: 60 });
    expect(edge.proxy).toHaveBeenCalledTimes(1);
  },
);
test.each(['120', 'date'])(
  '429 honors Retry-After seconds and HTTP dates: %s',
  async (value) => {
    const header =
      value === 'date' ? new Date(edge.now + 120_000).toUTCString() : value;
    response = () => json([], 429, { 'retry-after': header });
    await expect(request()).rejects.toMatchObject({ retryAfter: 120 });
  },
);
test('403 quota honors a longer provider hold instead of shortening it', async () => {
  response = () =>
    json([{ errorCode: 'REQUEST_LIMIT_EXCEEDED' }], 403, {
      'retry-after': '172800',
    });
  await expect(request()).rejects.toMatchObject({ retryAfter: 172800 });
});
test.each([
  json([{ errorCode: 'INSUFFICIENT_ACCESS' }], 403),
  new Response('not JSON', { status: 403 }),
  json({}, 401),
])(
  'genuine permission failures do not trip the quota gate: %#',
  async (failure) => {
    response = () => failure.clone();
    await expect(request()).rejects.toMatchObject({ code: 'access_denied' });
    expect(await held()).toEqual([]);
  },
);
test('uncertain writes stay uncertain and are never retried by the quota gate', async () => {
  edge.proxy.mockRejectedValueOnce(new Error('Response lost'));
  await expect(
    provider.createSalesforceActivity({ Subject: 'fixture' }),
  ).rejects.toThrow('Response lost');
  expect(edge.proxy).toHaveBeenCalledTimes(1);
  expect(await held()).toEqual([]);
});
test('late success cannot erase a newer hold; abandoned probes recover after their lease', async () => {
  await quota.holdSalesforceQuota(true, null);
  edge.now += 900_001;
  const probe = await quota.beginSalesforceRequest(true);
  await quota.holdSalesforceQuota(true, null);
  await quota.finishSalesforceProbe(probe, true);
  await expect(request()).rejects.toMatchObject({ retryAfter: 1800 });
  edge.now += 1_800_001;
  await quota.beginSalesforceRequest(true);
  edge.now += 30_001;
  expect(await quota.beginSalesforceRequest(true)).toBe(edge.now + 30_000);
});
test('simultaneous failures share one hold and repeated failed probes cap backoff at 24 hours', async () => {
  expect(
    await Promise.all([
      quota.holdSalesforceQuota(true, null),
      quota.holdSalesforceQuota(true, null),
    ]),
  ).toEqual([900, 900]);
  for (let attempt = 1; attempt <= 8; attempt++) {
    const previous = Math.min(86400, 900 * 2 ** (attempt - 1));
    edge.now += previous * 1000 + 1;
    await expect(quota.holdSalesforceQuota(true, null)).resolves.toBe(
      Math.min(86400, previous * 2),
    );
  }
});
test('checkpoint holds are honored without any previous request in this process', async () => {
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_sync (object_type,error_code,next_at)
    VALUES ('Lead','rate_limited:1800',$1)`,
    [new Date(edge.now + 1_800_000)],
  );
  await expect(request()).rejects.toMatchObject({
    code: 'rate_limited',
    retryAfter: 1800,
  });
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('in-flight CRM completion and principal changes cannot erase a shared hold', async () => {
  const store =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-store.ts');
  const state = await store.claimCrmSync('Lead');
  await quota.holdSalesforceQuota(true, null);
  const started = await store.beginCrmScan(
    state,
    { organizationId: '00D000000000001AAA', userId: '005000000000001AAA' },
    { fields: [], omitted: [] },
  );
  await store.commitCrmPage(started, {
    records: [],
    done: true,
    nextCursor: null,
    expected: 0,
  });
  expect(
    (await held()).every((row) => row.error_code === 'rate_limited:900'),
  ).toBe(true);
  await expect(request()).rejects.toMatchObject({ code: 'rate_limited' });
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('Preview does not start an automatic Salesforce CRM poller', async () => {
  const worker =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-worker.ts');
  const stop = worker.startSalesforceCrmWorker();
  expect(typeof stop).toBe('function');
  stop();
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('Preview refresh fails explicitly instead of leaving a queued job without a worker', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  try {
    const result = await h.request('/crm/salesforce/sync', {
      user: 'reader',
      method: 'POST',
    });
    expect(result.status).toBe(403);
    expect((await result.json()).error).toContain('only in published Glyph');
    expect(await held()).toEqual([]);
    expect(edge.proxy).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
