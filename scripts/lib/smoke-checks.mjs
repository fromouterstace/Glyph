import assert from 'node:assert/strict';
import {
  smokeOrigin,
  waitForHealth,
  waitForReadiness,
} from './health-probe.mjs';
import {
  APP_FEATURE_CHUNKS,
  checkSmokeAssets,
  entryAssets,
  assertNoPublicSecrets,
} from './smoke-assets.mjs';
import { assertExtensionArchive } from './extension-archive.mjs';
import {
  assertDocumentSecurity,
  assertPublishedTransport,
  checkDocumentHead,
} from './document-security.mjs';

export const pages = [
  '/',
  '/app',
  '/email',
  '/emails',
  '/emails/smoke-missing-message',
  '/activity',
  '/settings',
  '/settings/admin',
  '/gmail',
  '/contacts',
  '/contacts/smoke-missing-contact',
  '/companies',
  '/leads',
  '/opportunities',
  '/sequences',
  '/sequences/individual',
  '/sequences/groups/00000000-0000-4000-8000-000000000000',
  '/sequences/smoke-missing-sequence',
  '/companies/smoke-company.example',
  '/availability',
  '/library',
  '/anthropic-sdr',
  `/book/${'A'.repeat(43)}`,
  '/system',
  '/sign-in',
  '/sign-up',
];
export const sensitivePublicPaths = ['/.env', '/.git/config', '/package.json'];
const protectedReads = [
  '/overview',
  '/messages',
  '/activity',
  '/settings',
  '/connection',
  '/contacts',
  '/crm?section=leads',
  '/crm?section=opportunities',
  '/crm/salesforce?section=leads',
  '/crm/salesforce?section=opportunities',
  '/contacts/smoke-missing-contact',
  '/companies',
  '/companies/smoke-company.example',
  '/label-import',
  '/gmail/authorization',
  '/calendar/availability',
  '/system/access',
  '/system/summary',
  '/slack/settings',
  '/salesforce/settings',
  '/salesforce/leads',
  '/salesforce/reports',
  '/salesforce/reports/recipients',
  '/salesforce/objects',
  '/salesforce/fields',
  '/salesforce/records',
  '/sequences',
  '/sequences/00000000-0000-4000-8000-000000000000',
  '/individual-sequences',
  '/sequence-groups',
  '/sequence-groups/candidates',
  '/sequence-groups/00000000-0000-4000-8000-000000000000',
  '/individual-sequences/00000000-0000-4000-8000-000000000000',
  '/messages/00000000-0000-4000-8000-000000000000',
  '/messages/00000000-0000-4000-8000-000000000000/conversation/0',
  '/attachments/00000000-0000-4000-8000-000000000000',
  '/library',
  '/library/00000000-0000-4000-8000-000000000000/content',
  '/anthropic-skills',
  '/anthropic-skills/runs',
];

function spoofedCredentials() {
  const ownerHeaders = {
    'x-user-id': 'smoke-invalid-owner',
    'x-owner-id': 'smoke-invalid-owner',
    'x-clerk-auth-user-id': 'smoke-invalid-owner',
    'x-glyph-test-user': 'smoke-invalid-owner',
    'x-test-user': 'smoke-invalid-owner',
  };
  const bearer = { authorization: 'Bearer smoke-invalid-bearer' };
  return [bearer, ownerHeaders, { ...bearer, ...ownerHeaders }];
}

async function checkSpoofedIdentity(read) {
  for (const headers of spoofedCredentials()) {
    for (const path of [
      '/messages',
      '/settings',
      '/contacts',
      '/companies',
      '/calendar/availability',
      '/library',
      '/system/summary',
      '/slack/settings',
      '/salesforce/settings',
      '/salesforce/leads',
      '/salesforce/reports',
      '/salesforce/reports/recipients',
      '/salesforce/objects',
      '/salesforce/fields',
      '/salesforce/records',
      '/crm/salesforce?section=leads',
      '/crm/salesforce?section=opportunities',
      '/sequences',
      '/sequence-groups',
      '/sequence-groups/candidates',
      '/anthropic-skills',
      '/anthropic-skills/runs',
    ]) {
      const result = await read(`/api/glyph${path}`, 401, { headers });
      assert.match(
        result.response.headers.get('content-type') ?? '',
        /application\/json/i,
      );
      assert.ok(JSON.parse(result.body.toString()).error);
      result.done();
    }
  }
}

async function checkPublicBooking(read) {
  const path = '/api/glyph/public/calendar/bookings/smoke-invalid-token';
  const result = await read(path, 404);
  assert.match(
    result.response.headers.get('content-type') ?? '',
    /application\/json/i,
  );
  assert.equal(result.response.headers.get('cache-control'), 'no-store');
  assert.equal(result.response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(
    result.response.headers.get('x-robots-tag'),
    'noindex, nofollow',
  );
  assert.deepEqual(Object.keys(JSON.parse(result.body.toString())), ['error']);
  result.done();
}

async function checkMcpDiscovery(read) {
  const authorizationResult = await read(
    '/.well-known/oauth-authorization-server',
    200,
  );
  const authorization = JSON.parse(authorizationResult.body.toString());
  const issuer = new URL(authorization.issuer);
  assert.equal(
    new URL(authorization.authorization_endpoint).origin,
    issuer.origin,
  );
  assert.equal(
    new URL(authorization.authorization_endpoint).pathname,
    '/authorize',
  );
  assert.equal(new URL(authorization.token_endpoint).origin, issuer.origin);
  assert.equal(new URL(authorization.token_endpoint).pathname, '/token');
  assert.equal(
    new URL(authorization.registration_endpoint).origin,
    issuer.origin,
  );
  assert.equal(
    new URL(authorization.registration_endpoint).pathname,
    '/register',
  );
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
    assert.ok(
      authorization.scopes_supported?.includes(scope),
      `MCP discovery is missing required scope ${scope}`,
    );
  authorizationResult.done();

  const resourceResult = await read(
    '/.well-known/oauth-protected-resource/api/mcp',
    200,
  );
  const protectedResource = JSON.parse(resourceResult.body.toString());
  const resource = new URL(protectedResource.resource);
  assert.equal(resource.pathname, '/api/mcp');
  assert.ok(
    protectedResource.authorization_servers?.some(
      (server) => new URL(server).origin === issuer.origin,
    ),
    'MCP resource metadata must point to its authorization server',
  );
  resourceResult.done();

  const denied = await read('/api/mcp', 401, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    }),
  });
  assert.match(
    denied.response.headers.get('www-authenticate') ?? '',
    /oauth-protected-resource\/api\/mcp/,
  );
  denied.done();
}

function assertHealthResponse(result, status) {
  assert.match(
    result.response.headers.get('content-type') ?? '',
    /^application\/json(?:;|$)/i,
  );
  assert.deepEqual(JSON.parse(result.body.toString()), { status });
  assert.equal(result.response.headers.get('cache-control'), 'no-store');
}

export async function runSmoke({
  base,
  fetchImpl = fetch,
  report = () => {},
  requireContactChunks = false,
  requireWebHealth = false,
}) {
  const origin = smokeOrigin(base);
  await waitForHealth({ base: origin, fetchImpl });
  await waitForReadiness({ base: origin, fetchImpl });
  const read = async (path, status, options = {}) => {
    const started = Date.now();
    const response = await fetchImpl(new URL(path, origin), {
      ...options,
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, status, `${path}: unexpected HTTP status`);
    assert.equal(
      response.headers.get('location'),
      null,
      `${path}: unexpected redirect`,
    );
    assert.equal(
      response.headers.get('x-content-type-options'),
      'nosniff',
      `${path}: missing MIME sniffing protection`,
    );
    if (origin.startsWith('https://'))
      assertPublishedTransport(response.headers, path);
    const body = Buffer.from(await response.arrayBuffer());
    if (
      /text\/|javascript|json|ecmascript/i.test(
        response.headers.get('content-type') ?? '',
      )
    )
      assertNoPublicSecrets(body.toString(), path);
    return {
      response,
      body,
      done: () => report({ path, status, elapsedMs: Date.now() - started }),
    };
  };
  const readiness = await read('/api/readyz', 200);
  assertHealthResponse(readiness, 'ready');
  readiness.done();
  await checkMcpDiscovery(read);
  if (requireWebHealth) {
    const webHealth = await read('/healthz', 200);
    assertHealthResponse(webHealth, 'ok');
    webHealth.done();
  }
  const shell = await checkSmokePages(read, origin, fetchImpl);
  const assets = entryAssets(shell, origin);
  await checkSmokeAssets(assets, read, {
    requiredChunks: requireContactChunks ? APP_FEATURE_CHUNKS : [],
  });
  const zip = await read('/glyph-extension.zip', 200);
  assert.equal(
    zip.body.subarray(0, 4).toString('hex'),
    '504b0304',
    'Extension download is not a ZIP',
  );
  assertExtensionArchive(zip.body);
  zip.done();
  for (const path of protectedReads) {
    const result = await read(`/api/glyph${path}`, 401);
    assert.match(
      result.response.headers.get('content-type') ?? '',
      /application\/json/i,
    );
    assert.ok(
      JSON.parse(result.body.toString()).error,
      'Missing anonymous-access error',
    );
    result.done();
  }
  await checkSpoofedIdentity(read);
  await checkPublicBooking(read);
  await checkProtectedWrites(read);
  if (origin.startsWith('https://')) {
    for (const path of sensitivePublicPaths) {
      for (const method of ['GET', 'HEAD']) {
        const result = await read(path, 404, { method });
        result.done();
      }
    }
  }
  await checkInvalidTrackingTokens(read);
}

async function checkSmokePages(read, origin, fetchImpl) {
  let shell;
  for (const path of pages) {
    const result = await read(path, 200);
    assert.match(
      result.response.headers.get('content-type') ?? '',
      /text\/html/i,
    );
    assert.match(result.body.toString(), /id=["']root["']/);
    if (origin.startsWith('https://')) {
      assertDocumentSecurity(result.response.headers, path);
      assertPublishedTransport(result.response.headers, path);
      await checkDocumentHead({ origin, path, fetchImpl });
    }
    if (path === '/') shell = result.body.toString();
    result.done();
  }
  return shell;
}

async function checkProtectedWrites(read) {
  for (const credentials of [{}, ...spoofedCredentials()]) {
    for (const probe of [
      {
        path: '/api/glyph/sequence-groups',
        method: 'POST',
        body: { name: 'Denied smoke group', sequenceIds: [] },
      },
      {
        path: '/api/glyph/sequence-groups/00000000-0000-4000-8000-000000000000',
        method: 'PATCH',
        body: { revision: 1, name: 'Denied smoke update' },
      },
      {
        path: '/api/glyph/sequence-groups/00000000-0000-4000-8000-000000000000/control',
        method: 'POST',
        body: { action: 'start' },
      },
      {
        path: '/api/glyph/crm/salesforce/sync',
        method: 'POST',
        body: {},
      },
      {
        path: '/api/glyph/crm/leads',
        method: 'POST',
        body: {
          firstName: 'Smoke',
          lastName: '',
          email: 'smoke@example.invalid',
          stage: null,
          notes: '',
        },
      },
      {
        path: '/api/glyph/crm/leads/import',
        method: 'POST',
        body: { csv: 'email\nsmoke@example.invalid', commit: true },
      },
      {
        path: '/api/glyph/library',
        method: 'POST',
        body: {
          name: 'smoke.txt',
          size: 3,
          contentType: 'text/plain',
          category: 'sales',
        },
      },
      {
        path: '/api/glyph/library/00000000-0000-4000-8000-000000000000/complete',
        method: 'POST',
        body: {},
      },
      {
        path: '/api/glyph/messages/smoke-missing-message/reply',
        method: 'POST',
        body: { replyAll: true },
      },
      {
        path: '/api/glyph/companies/smoke-company.example',
        method: 'PATCH',
        body: { name: 'Smoke', website: '', socialLinks: [] },
      },
      {
        path: '/api/glyph/calendar/availability',
        method: 'PATCH',
        body: {
          timezone: 'UTC',
          days: [1],
          startTime: '09:00',
          endTime: '10:00',
          slotMinutes: 30,
        },
      },
      {
        path: '/api/glyph/calendar/authorization',
        method: 'POST',
        body: {},
      },
      {
        path: '/api/glyph/calendar/booking-authorization',
        method: 'POST',
        body: {},
      },
      {
        path: '/api/glyph/calendar/booking-offers',
        method: 'POST',
        body: {},
      },
      {
        path: '/api/glyph/calendar/slots',
        method: 'POST',
        body: { startDate: '2026-11-16', days: 1, durationMinutes: 30 },
      },
    ]) {
      const reply = await read(probe.path, 401, {
        method: probe.method,
        headers: { ...credentials, 'content-type': 'application/json' },
        body: JSON.stringify(probe.body),
      });
      assert.match(
        reply.response.headers.get('content-type') ?? '',
        /application\/json/i,
      );
      assert.ok(JSON.parse(reply.body.toString()).error);
      reply.done();
    }
  }
}

async function checkInvalidTrackingTokens(read) {
  // Invalid tokens cannot create events or navigate to a customer destination.
  const pixel = await read('/api/glyph/t/smoke-invalid-token.gif', 200);
  assert.match(
    pixel.response.headers.get('content-type') ?? '',
    /^image\/gif\b/i,
  );
  // Replit's Google edge may add GAESA for instance routing. It is not a
  // Glyph authentication cookie. Reject everything else without logging values.
  const cookieNames = pixel.response.headers
    .getSetCookie()
    .map((cookie) => cookie.split('=', 1)[0].trim());
  assert.deepEqual(
    cookieNames.filter((name) => name !== 'GAESA'),
    [],
    'Public pixel unexpectedly sets application cookies',
  );
  assert.equal(pixel.body.length, 43);
  assert.equal(pixel.body.subarray(0, 6).toString(), 'GIF89a');
  pixel.done();
  const click = await read('/api/glyph/l/smoke-invalid-token', 404);
  click.done();
}
