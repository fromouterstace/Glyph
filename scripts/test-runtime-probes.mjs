import test from 'node:test';
import assert from 'node:assert/strict';
import { isApiProxyRoute } from './lib/api-proxy-routes.mjs';
import { runHttpContracts, runRuntimeProbes } from './lib/runtime-probes.mjs';

const base = 'http://127.0.0.1:43210';

test('runtime proxy forwards MCP OAuth endpoints and metadata to the API', () => {
  for (const path of [
    '/authorize',
    '/token',
    '/register',
    '/revoke',
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-protected-resource/api/mcp',
    '/api/mcp',
  ])
    assert.equal(isApiProxyRoute(path), true, path);
});

test('runtime proxy does not capture frontend routes with similar prefixes', () => {
  for (const path of [
    '/',
    '/sequences',
    '/authorize-extra',
    '/tokenize',
    '/.well-known/oauth-protected-resource-fake',
  ])
    assert.equal(isApiProxyRoute(path), false, path);
});

function fixture() {
  const calls = [];
  const response = new Response('<html><div id="root"></div></html>', {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy':
        "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; font-src 'self'",
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'cache-control': 'no-store',
    },
  });
  const options = {
    base,
    command: async (...args) => {
      calls.push(['http', ...args]);
    },
    smoke: async (input) => {
      calls.push(['smoke', input]);
    },
    fetchImpl: async (url, options) => {
      calls.push(['document', url, options]);
      return response;
    },
  };
  return { calls, options, response };
}
test('release HTTP and smoke checks use the production harness and validate protected document headers', async () => {
  const f = fixture();
  await runRuntimeProbes(f.options);
  const request = f.calls.at(-1)[2];
  assert.equal(request.redirect, 'manual');
  assert.ok(request.signal instanceof AbortSignal);
  assert.equal(request.signal.aborted, false);
  assert.deepEqual(f.calls, [
    ['http', ['test:tracking-http'], { GLYPH_HTTP_BASE_URL: base }],
    ['smoke', { base, requireContactChunks: true, requireWebHealth: true }],
    ['document', `${base}/companies/smoke-company.example`, request],
  ]);
  assert.equal(f.response.bodyUsed, true);
});
test('an HTTP-contract failure prevents smoke and a successful runtime result', async () => {
  const f = fixture();
  f.options.command = async () => {
    throw new Error('http_failed');
  };
  await assert.rejects(runRuntimeProbes(f.options), /http_failed/);
  assert.deepEqual(f.calls, []);
});
test('the standalone HTTP stage forwards the isolated origin and propagates contract failure', async () => {
  const f = fixture();
  await runHttpContracts(f.options);
  assert.deepEqual(f.calls, [
    ['http', ['test:tracking-http'], { GLYPH_HTTP_BASE_URL: base }],
  ]);
  f.options.command = async () => {
    throw new Error('http_failed');
  };
  await assert.rejects(runHttpContracts(f.options), /http_failed/);
});
test('a compiled smoke failure prevents document checks and a successful runtime result', async () => {
  const f = fixture();
  f.options.smoke = async () => {
    throw new Error('smoke_failed');
  };
  await assert.rejects(runRuntimeProbes(f.options), /smoke_failed/);
  assert.deepEqual(
    f.calls.map(([name]) => name),
    ['http'],
  );
});
test('missing production headers cannot pass the runtime gate', async () => {
  const f = fixture();
  f.response.headers.delete('x-content-type-options');
  await assert.rejects(runRuntimeProbes(f.options), /nosniff/);
});

for (const status of [302, 404, 500, 503]) {
  test(`a secured ${status} document response cannot pass the runtime gate`, async () => {
    const f = fixture();
    f.options.fetchImpl = async () =>
      new Response('unavailable', { status, headers: f.response.headers });
    await assert.rejects(
      runRuntimeProbes(f.options),
      /unexpected document status/,
    );
  });
}

test('a redirect header cannot pass even when the final document status is 200', async () => {
  const f = fixture();
  f.response.headers.set('location', '/sign-in');
  await assert.rejects(runRuntimeProbes(f.options), /document redirect/);
});

test('a JSON response with security headers is not an HTML document', async () => {
  const f = fixture();
  f.response.headers.set('content-type', 'application/json');
  await assert.rejects(runRuntimeProbes(f.options), /expected HTML document/);
});

test('document fetch rejection fails the runtime gate rather than being swallowed', async () => {
  const f = fixture();
  f.options.fetchImpl = async () => {
    throw new DOMException('document request deadline', 'TimeoutError');
  };
  await assert.rejects(runRuntimeProbes(f.options), { name: 'TimeoutError' });
});
