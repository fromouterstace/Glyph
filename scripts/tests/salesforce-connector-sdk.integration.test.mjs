import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// Use the installed SDK, not the shared service harness's connector mock.
const apiRequire = createRequire(
  new URL('../../artifacts/api-server/package.json', import.meta.url),
);
const { ReplitConnectors } = apiRequire('@replit/connectors-sdk');
const identity = apiRequire(
  join(dirname(apiRequire.resolve('@replit/connectors-sdk')), 'identity.js'),
);
let connector;
beforeEach(() => {
  vi.spyOn(identity, 'buildHeaders').mockResolvedValue({
    'X-Replit-Token': 'fixture-identity-not-a-real-credential',
  });
  connector = new ReplitConnectors({
    baseUrl: 'https://connectors.example.invalid',
  });
});
afterEach(() => vi.restoreAllMocks());

test.each([
  ['GET', '/services/oauth2/userinfo'],
  ['GET', '/services/data/v66.0/query?q=SELECT%20Id%20FROM%20Lead'],
  ['POST', '/services/data/v66.0/sobjects/Task'],
  ['POST', '/services/data/v66.0/actions/standard/convertLead'],
  ['PATCH', '/services/data/v66.0/sobjects/Lead/00Q000000000001AAA'],
])(
  'installed SDK keeps %s %s on the managed connector',
  async (method, path) => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ fixture: true }));
    const body =
      method === 'GET' ? undefined : JSON.stringify({ fixture: true });
    const response = await connector.proxy('salesforce', path, {
      method,
      body,
    });
    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `https://connectors.example.invalid/api/v2/proxy${path}`,
      {
        method,
        headers: {
          'X-Replit-Token': 'fixture-identity-not-a-real-credential',
          'Connector-Name': 'salesforce',
        },
        ...(body ? { body } : {}),
      },
    );
  },
);

test.each(['GET', 'POST', 'PATCH'])(
  'installed SDK preserves a redirect-wrapped 403 for %s without retrying',
  async (method) => {
    const upstream = Response.json(
      { error: { message: 'Provider redirect was not followed' } },
      { status: 403 },
    );
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(upstream);
    const response = await connector.proxy(
      'salesforce',
      '/services/data/v66.0/sobjects/Task',
      { method },
    );
    expect(response).toBe(upstream);
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

test('installed SDK does not replay an uncertain Salesforce write after transport failure', async () => {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new TypeError('fixture connection reset'));
  await expect(
    connector.proxy('salesforce', '/services/data/v66.0/sobjects/Task', {
      method: 'POST',
      body: JSON.stringify({ Subject: 'fixture' }),
    }),
  ).rejects.toThrow('fixture connection reset');
  expect(fetch).toHaveBeenCalledTimes(1);
});
