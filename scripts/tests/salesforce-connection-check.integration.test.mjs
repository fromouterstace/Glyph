import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { serviceHarness, edge, json } from './helpers/service-harness.mjs';

let h, createCheck, now, calls;
const originalAdmins = process.env.GLYPH_ADMIN_EMAILS;
const identity = () => ({
  organization_id: '00Diw000005QdyvEAC',
  user_id: '005000000000001AAA',
  urls: {
    rest: 'https://connect-flow-3312.my.salesforce.com/services/data/v{version}/',
  },
});
beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = 'admin@example.invalid';
  h = await serviceHarness();
  ({ createSalesforceConnectionCheck: createCheck } =
    await import('../../artifacts/api-server/src/lib/salesforce-connection-check.ts'));
});
afterAll(async () => {
  await h?.close();
  if (originalAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = originalAdmins;
});
beforeEach(async () => {
  now = Date.UTC(2026, 11, 7);
  calls = 0;
  await h.sql('TRUNCATE glyph_salesforce_crm_sync');
  edge.proxy.mockReset().mockImplementation(async (connector, path, init) => {
    expect(connector).toBe('salesforce');
    expect(path).toBe('/services/oauth2/userinfo');
    expect(init.method).toBe('GET');
    calls++;
    return json(identity());
  });
});

test('disabled acceptance never calls Salesforce or reports verified', async () => {
  expect(await createCheck()()).toEqual({
    status: 'not_run',
    reason: 'explicit_opt_in_required',
  });
  expect(calls).toBe(0);
});
test('enabled acceptance verifies the exact domain and organization without exposing identity', async () => {
  const check = createCheck({ now: () => now });
  const result = await check(true);
  expect(result.status).toBe('verified');
  expect(JSON.stringify(result)).not.toContain('005000');
  expect((await check(true)).reason).toBe('check_interval');
  now += 3_600_000;
  expect((await check(true)).status).toBe('verified');
  expect(calls).toBe(2);
});
test.each(['00Diw000005Qdyv', '00Diw000005QdyvEAC'])(
  'accepts Salesforce 15- and 18-character forms for the pinned organization',
  async (organization_id) => {
    edge.proxy.mockResolvedValue(json({ ...identity(), organization_id }));
    expect((await createCheck()(true)).status).toBe('verified');
  },
);
test.each([
  { organization_id: '00D000000000002AAA' },
  { urls: { rest: 'https://na24.salesforce.com/services/data/' } },
  {
    urls: {
      rest: 'https://connect-flow-3312.my.salesforce.com.evil.invalid/services/data/',
    },
  },
  {
    urls: {
      rest: 'http://connect-flow-3312.my.salesforce.com/services/data/',
    },
  },
  {
    urls: {
      rest: 'https://user:fixture@connect-flow-3312.my.salesforce.com/services/data/',
    },
  },
  { urls: {} },
])(
  'wrong or unverifiable connection targets cannot pass acceptance: %#',
  async (changes) => {
    edge.proxy.mockResolvedValue(json({ ...identity(), ...changes }));
    expect((await createCheck()(true)).status).toBe('failed');
  },
);
test('acceptance honors durable quota state without a provider call', async () => {
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_sync(object_type,error_code,next_at)
     VALUES ('Lead','rate_limited:7200',$1)`,
    [new Date(edge.now + 7_200_000)],
  );
  const result = await createCheck()(true);
  expect(result).toMatchObject({ status: 'deferred', reason: 'rate_limited' });
  expect(calls).toBe(0);
});
test('overlapping checks coalesce admission and unknown errors never leak provider text', async () => {
  const pending = Promise.withResolvers();
  const check = createCheck({ read: () => pending.promise, now: () => now });
  const first = check(true);
  expect((await check(true)).reason).toBe('check_in_progress');
  pending.reject(new Error('private provider payload'));
  const result = await first;
  expect(result).toMatchObject({
    status: 'failed',
    reason: 'connection_unverified',
  });
  expect(JSON.stringify(result)).not.toContain('private');
});
test('proxy redirects provide actionable errors while genuine permission errors stay distinct', async () => {
  edge.proxy.mockImplementation(async () =>
    json(
      {
        error: {
          message:
            "The provider answered with a redirect, which Replit's proxy does not follow, so its response was not returned.",
        },
      },
      403,
    ),
  );
  const response = await h.request('/salesforce/verify', {
    user: 'system_admin',
    method: 'POST',
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toContain(
    'https://connect-flow-3312.my.salesforce.com',
  );
  expect((await createCheck()(true)).reason).toBe('connection_redirected');
  edge.proxy.mockImplementation(async () =>
    json([{ errorCode: 'INSUFFICIENT_ACCESS' }], 403),
  );
  expect((await createCheck()(true)).reason).toBe('access_denied');
});

test.each(['/salesforce/leads', '/salesforce/reports', '/salesforce/objects'])(
  'redirect guidance reaches the %s UI endpoint without retrying the provider',
  async (path) => {
    edge.proxy.mockClear().mockImplementation(async () =>
      json(
        {
          error: {
            message:
              "The provider answered with a redirect, which Replit's proxy does not follow, so its response was not returned.",
          },
        },
        403,
      ),
    );
    const response = await h.request(path, { user: 'system_admin' });
    expect([409, 503]).toContain(response.status);
    expect((await response.json()).error).toContain(
      'https://connect-flow-3312.my.salesforce.com',
    );
    expect(edge.proxy).toHaveBeenCalledTimes(1);
  },
);
