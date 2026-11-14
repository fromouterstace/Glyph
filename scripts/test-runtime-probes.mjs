import test from 'node:test';
import assert from 'node:assert/strict';
import { runRuntimeProbes } from './lib/runtime-probes.mjs';

const base = 'http://127.0.0.1:43210';
function fixture() {
  const calls = [];
  const response = new Response('fixture', {
    headers: {
      'content-security-policy':
        "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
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
    fetchImpl: async (url) => {
      calls.push(['document', url]);
      return response;
    },
  };
  return { calls, options, response };
}
test('release HTTP and smoke checks use the production harness and validate protected document headers', async () => {
  const f = fixture();
  await runRuntimeProbes(f.options);
  assert.deepEqual(f.calls, [
    ['http', ['test:tracking-http'], { GLYPH_HTTP_BASE_URL: base }],
    ['smoke', { base, requireContactChunks: true, requireWebHealth: true }],
    ['document', `${base}/companies/smoke-company.example`],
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
