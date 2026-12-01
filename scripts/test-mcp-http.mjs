import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { waitForHealth } from './lib/health-probe.mjs';

const base = process.env.GLYPH_HTTP_BASE_URL || 'http://127.0.0.1:80';
const origin = new URL(base);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))
  throw new Error('MCP HTTP checks require a local running app.');
const request = (path, options = {}) =>
  fetch(`${base}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5_000),
    ...options,
  });

before(() => waitForHealth({ base }));

test('MCP metadata publishes PKCE endpoints and every supported scope', async () => {
  const authorizationResponse = await request(
    '/.well-known/oauth-authorization-server',
  );
  assert.equal(authorizationResponse.status, 200);
  const authorization = await authorizationResponse.json();
  const issuer = new URL(authorization.issuer);
  assert.equal(
    new URL(authorization.registration_endpoint).pathname,
    '/register',
  );
  assert.equal(new URL(authorization.token_endpoint).pathname, '/token');
  assert.deepEqual(authorization.token_endpoint_auth_methods_supported, [
    'none',
  ]);
  assert.deepEqual(authorization.revocation_endpoint_auth_methods_supported, [
    'none',
  ]);
  for (const scope of [
    'glyph:read',
    'glyph:activity:read',
    'glyph:sequence:draft',
    'glyph:sequence:enrollments:read',
  ])
    assert.ok(authorization.scopes_supported.includes(scope));

  const resourceResponse = await request(
    '/.well-known/oauth-protected-resource/api/mcp',
  );
  assert.equal(resourceResponse.status, 200);
  const resource = await resourceResponse.json();
  assert.equal(new URL(resource.resource).pathname, '/api/mcp');
  assert.ok(
    resource.authorization_servers.some(
      (server) => new URL(server).origin === issuer.origin,
    ),
  );
});

test('MCP HTTP challenges anonymous and forged identity requests', async () => {
  const requestBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {},
  });
  for (const headers of [
    {},
    { 'x-owner-id': 'forged-owner', 'x-test-user': 'forged-owner' },
  ]) {
    const response = await request('/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: requestBody,
    });
    assert.equal(response.status, 401);
    assert.match(
      response.headers.get('www-authenticate') ?? '',
      /oauth-protected-resource\/api\/mcp/,
    );
    assert.equal(response.headers.get('location'), null);
  }
});
