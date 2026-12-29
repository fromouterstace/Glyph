import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertDocumentSecurity,
  assertPublishedTransport,
  checkDocumentHead,
} from './lib/document-security.mjs';
import { runSmoke } from './lib/smoke-checks.mjs';

const valid = {
  'content-security-policy':
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; font-src 'self'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cache-control': 'no-store',
};

function mcpResponse(path) {
  const origin = 'https://glyph.example';
  const headers = {
    'x-content-type-options': 'nosniff',
    'strict-transport-security': 'max-age=63072000; includeSubDomains',
  };
  if (path === '/.well-known/oauth-authorization-server')
    return Response.json(
      {
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        scopes_supported: [
          'glyph:read',
          'glyph:activity:read',
          'glyph:sequence:draft',
          'glyph:sequence:enrollments:read',
        ],
      },
      { headers },
    );
  if (path === '/.well-known/oauth-protected-resource/api/mcp')
    return Response.json(
      {
        resource: `${origin}/api/mcp`,
        authorization_servers: [origin],
      },
      { headers },
    );
  if (path === '/api/mcp')
    return Response.json(
      { error: 'Unauthorized' },
      {
        status: 401,
        headers: {
          ...headers,
          'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`,
        },
      },
    );
  return null;
}

test('booking documents require no-referrer on GET, query URLs and HEAD without weakening other pages', () => {
  const path = `/book/${'A'.repeat(43)}`;
  const booking = new Headers({
    ...valid,
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex, nofollow',
  });
  for (const url of [path, `${path}?slot=selected`, `${path} HEAD`]) {
    assert.doesNotThrow(() => assertDocumentSecurity(booking, url));
    assert.throws(
      () => assertDocumentSecurity(new Headers(valid), url),
      /referrer-policy/,
    );
  }
  const indexed = new Headers(booking);
  indexed.delete('x-robots-tag');
  assert.throws(
    () => assertDocumentSecurity(indexed, path),
    /indexing protection/,
  );
  assert.throws(
    () => assertDocumentSecurity(booking, '/emails'),
    /referrer-policy/,
  );
});

test('the document oracle requires actual response headers, not HTML metadata or source config', () => {
  assert.doesNotThrow(() =>
    assertDocumentSecurity(new Headers(valid), '/emails'),
  );
  for (const name of Object.keys(valid)) {
    const headers = new Headers(valid);
    headers.delete(name);
    assert.throws(
      () => assertDocumentSecurity(headers, '/emails'),
      /\/emails:/,
    );
  }
  const weak = new Headers({
    ...valid,
    'content-security-policy':
      "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
  });
  assert.throws(
    () => assertDocumentSecurity(weak, '/emails'),
    /frame-ancestors/,
  );
});

test('production HTTPS smoke fails immediately when HTML lacks its policies', async () => {
  const fetchImpl = async (input) => {
    const path = new URL(input).pathname;
    const mcp = mcpResponse(path);
    if (mcp) return mcp;
    if (path === '/api/healthz')
      return Response.json(
        { status: 'ok' },
        {
          headers: {
            'x-content-type-options': 'nosniff',
            'strict-transport-security': 'max-age=63072000',
          },
        },
      );
    if (path === '/api/readyz')
      return Response.json(
        { status: 'ready' },
        {
          headers: {
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'strict-transport-security': 'max-age=63072000',
          },
        },
      );
    return new Response('<html><div id="root"></div></html>', {
      headers: {
        'content-type': 'text/html',
        'x-content-type-options': 'nosniff',
        'strict-transport-security': 'max-age=63072000',
      },
    });
  };
  await assert.rejects(
    runSmoke({ base: 'https://glyph.example', fetchImpl }),
    /missing CSP/,
  );
});

test('production HTTPS smoke rejects missing no-sniff headers on API data responses', async () => {
  const fetchImpl = async (input) => {
    const path = new URL(input).pathname;
    if (path === '/api/healthz')
      return Response.json(
        { status: 'ok' },
        {
          headers: {
            'x-content-type-options': 'nosniff',
            'strict-transport-security': 'max-age=63072000',
          },
        },
      );
    if (path === '/api/readyz')
      return Response.json(
        { status: 'ready' },
        {
          headers: {
            'cache-control': 'no-store',
            'strict-transport-security': 'max-age=63072000',
          },
        },
      );
    return new Response('', {
      headers: {
        'content-type': 'text/html',
        'strict-transport-security': 'max-age=63072000',
      },
    });
  };
  await assert.rejects(
    runSmoke({ base: 'https://glyph.example', fetchImpl }),
    /missing MIME sniffing protection/,
  );
});

test('conflicting CSP duplicates cannot hide behind a valid directive in either order', () => {
  for (const name of ['frame-ancestors', 'object-src', 'base-uri', 'font-src'])
    for (const first of [true, false]) {
      const unsafe = `${name} *`;
      const policy = valid['content-security-policy'];
      const headers = new Headers({
        ...valid,
        'content-security-policy': first
          ? `${unsafe}; ${policy}`
          : `${policy}; ${unsafe}`,
      });
      assert.throws(
        () => assertDocumentSecurity(headers, '/emails'),
        /ambiguous duplicate/,
      );
    }
});

test('published transport cannot silently drop HSTS or shorten its one-year floor', () => {
  for (const policy of ['', 'max-age=0', 'max-age=31535999', 'invalid'])
    assert.throws(
      () =>
        assertPublishedTransport(
          new Headers({ 'strict-transport-security': policy }),
          '/',
        ),
      /HSTS/,
    );
  assert.doesNotThrow(() =>
    assertPublishedTransport(
      new Headers({
        'strict-transport-security': 'max-age=63072000; includeSubDomains',
      }),
      '/',
    ),
  );
});

test('HEAD policy checks reject redirects, non-HTML, missing policies and response bodies', async () => {
  const headers = {
    ...valid,
    'content-type': 'text/html',
    'strict-transport-security': 'max-age=63072000',
  };
  const run = (response) =>
    checkDocumentHead({
      origin: 'https://glyph.example',
      path: '/emails',
      fetchImpl: async (_url, options) => {
        assert.equal(options.method, 'HEAD');
        assert.equal(options.redirect, 'manual');
        assert.ok(options.signal instanceof AbortSignal);
        return response;
      },
    });
  await run(new Response(null, { headers }));
  for (const response of [
    new Response(null, { status: 302, headers }),
    new Response(null, { headers: { ...headers, location: '/sign-in' } }),
    new Response(null, {
      headers: { ...headers, 'content-type': 'application/json' },
    }),
    new Response(null, { headers: { ...headers, 'x-frame-options': '' } }),
    new Response(null, {
      headers: { ...headers, 'strict-transport-security': '' },
    }),
    new Response('unexpected body', { headers }),
  ])
    await assert.rejects(run(response));
});
