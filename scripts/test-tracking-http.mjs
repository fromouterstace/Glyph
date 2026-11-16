import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { waitForHealth } from './lib/health-probe.mjs';
import { readdir, readFile } from 'node:fs/promises';
import { privateRouteCases } from './lib/private-route-discovery.mjs';

// These checks never target production or request a real customer's pixel.
const base = process.env.GLYPH_HTTP_BASE_URL || 'http://127.0.0.1:80';
const origin = new URL(base);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))
  throw new Error(
    'HTTP contract tests require a local running app, never production.',
  );
const pixel = `${base}/api/glyph/t/not-a-customer-pixel.gif`;
const request = (url, options = {}) =>
  fetch(url, { signal: AbortSignal.timeout(5_000), ...options });

// Retry startup health only, never a failed security or persistence assertion.
before(() => waitForHealth({ base }));

test('external read-only gateway rejects anonymous reads and every mutation method', async () => {
  for (const path of ['connection', 'snapshot']) {
    const response = await request(`${base}/api/glyph/external/${path}`);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  }
  for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await request(`${base}/api/glyph/external/snapshot`, {
      method,
    });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET');
  }
});

test('malformed JSON is a client error, not a server failure', async () => {
  const response = await request(`${base}/api/glyph/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"private_message":',
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: 'Enter a valid JSON request body.',
  });
});

test('oversized JSON returns an explicit payload limit error', async () => {
  const response = await request(`${base}/api/glyph/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'x'.repeat(600_000) }),
  });
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), {
    error: 'The request body is too large.',
  });
});

test('test-harness identity headers cannot authenticate against the running application', async () => {
  const response = await request(`${base}/api/glyph/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-test-user': 'fixture-owner',
      origin: base,
    },
    body: '{}',
  });
  assert.equal(response.status, 401);
});

test('health remains public and exposes only its status', async () => {
  const response = await request(`${base}/api/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('authenticated owner API returns no-sniff and no-store even on auth rejection', async () => {
  const response = await request(`${base}/api/glyph/settings`, {
    redirect: 'manual',
    headers: { accept: 'application/json' },
  });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('readiness publicly establishes bounded database readiness without exposing details', async () => {
  const response = await request(`${base}/api/readyz`, { redirect: 'manual' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('location'), null);
  assert.deepEqual(await response.json(), { status: 'ready' });
});

test('public booking links are no-store, do not reveal owner state, and reject cross-site confirmation', async () => {
  const token = 'A'.repeat(43);
  const url = `${base}/api/glyph/public/calendar/bookings/${token}`;
  const lookup = await request(url, { redirect: 'manual' });
  assert.equal(lookup.status, 404);
  assert.equal(lookup.headers.get('cache-control'), 'no-store');
  assert.equal(lookup.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(lookup.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(lookup.headers.get('location'), null);
  const booking = await request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      start: '2026-11-16T17:00:00.000Z',
      guestName: 'Smoke Guest',
      guestEmail: 'smoke@example.invalid',
    }),
  });
  assert.equal(booking.status, 403);
});

const routeDirectory = new URL(
  '../artifacts/api-server/src/routes/',
  import.meta.url,
);
const routeSources = await Promise.all(
  (await readdir(routeDirectory))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFile(new URL(name, routeDirectory), 'utf8')),
);
const routes = privateRouteCases(routeSources);
assert.ok(
  routes.length >= 30,
  'Private route discovery unexpectedly lost coverage',
);
const credentials = [
  ['anonymous', {}],
  ['invalid bearer', { authorization: 'Bearer invalid-token' }],
  [
    'forged owner',
    { 'x-owner-id': 'spoofed-owner', 'x-test-user': 'spoofed-owner' },
  ],
  [
    'combined forgery',
    { authorization: 'Bearer invalid-token', 'x-owner-id': 'spoofed-owner' },
  ],
];
for (const { method, path } of routes) {
  for (const [kind, headers] of credentials) {
    test(`${kind} ${method} ${path} cannot access private routes`, async () => {
      const response = await request(`${base}/api${path}`, {
        method,
        redirect: 'manual',
        headers: {
          ...headers,
          accept: 'application/json',
          'content-type': 'application/json',
          origin: base,
        },
        ...(!['GET', 'HEAD'].includes(method) ? { body: '{}' } : {}),
      });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('location'), null);
    });
  }
}

for (const accept of ['image/*', '*/*', 'text/html']) {
  test(`public pixel returns an image, not a sign-in handshake, for ${accept}`, async () => {
    const response = await request(pixel, {
      redirect: 'manual',
      headers: {
        accept,
        'user-agent': 'Mozilla/5.0 (compatible; GoogleImageProxy)',
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('location'), null);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.match(response.headers.get('content-type'), /^image\/gif\b/);
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(body.length, 43);
    assert.equal(body.subarray(0, 6).toString(), 'GIF89a');
  });
}

test('HEAD on the public pixel returns no body or authentication redirect', async () => {
  const response = await request(pixel, {
    method: 'HEAD',
    redirect: 'manual',
    headers: { accept: 'text/html' },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('location'), null);
  assert.equal((await response.arrayBuffer()).byteLength, 0);
});

test('invalid public click tokens give an explicit 404, not a sign-in redirect', async () => {
  const response = await request(`${base}/api/glyph/l/not-a-token`, {
    redirect: 'manual',
    headers: { accept: 'text/html' },
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('location'), null);
});

test('moving public tracking outside Clerk does not permit anonymous message preparation', async () => {
  const response = await request(`${base}/api/glyph/native/prepare`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      origin: base,
    },
    body: '{}',
  });
  assert.equal(response.status, 401);
});
