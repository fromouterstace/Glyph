import test from 'node:test';
import assert from 'node:assert/strict';
import { pages, runSmoke, sensitivePublicPaths } from './lib/smoke-checks.mjs';
import { extensionZip } from './tests/helpers/extension-archive.mjs';

const publishedHeaders = {
  'content-security-policy':
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; font-src 'self'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cache-control': 'no-store',
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
};

for (const suffix of [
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
  '/sequences/00000000-0000-4000-8000-000000000000',
  '/sequence-groups',
  '/sequence-groups/candidates',
  '/sequence-groups/00000000-0000-4000-8000-000000000000',
]) {
  test(`smoke rejects anonymous reads of ${suffix}`, async () => {
    const calls = [];
    await assert.rejects(
      runSmoke({
        base: 'http://localhost',
        fetchImpl: fixture(
          new Map([
            [`/api/glyph${suffix}`, () => Response.json({ unsafe: true })],
          ]),
          calls,
        ),
      }),
      /unexpected HTTP status/,
    );
    assert.ok(calls.includes(`/api/glyph${suffix}`));
  });
}

for (const suffix of [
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
]) {
  test(`smoke rejects forged owner access to ${suffix}`, async () => {
    const calls = [];
    await assert.rejects(
      runSmoke({
        base: 'http://localhost',
        fetchImpl: fixture(
          new Map([
            [
              `/api/glyph${suffix}`,
              (options) =>
                options.headers?.['x-owner-id']
                  ? Response.json({ unsafe: true })
                  : Response.json({ error: 'Sign in' }, { status: 401 }),
            ],
          ]),
          calls,
        ),
      }),
      /unexpected HTTP status/,
    );
    assert.ok(calls.includes(`/api/glyph${suffix}`));
  });
}

for (const [path, method] of [
  ['/api/glyph/sequence-groups', 'POST'],
  ['/api/glyph/sequence-groups/00000000-0000-4000-8000-000000000000', 'PATCH'],
  [
    '/api/glyph/sequence-groups/00000000-0000-4000-8000-000000000000/control',
    'POST',
  ],
]) {
  test(`smoke rejects an anonymous or forged ${method} to tracking groups`, async () => {
    const calls = [];
    await assert.rejects(
      runSmoke({
        base: 'http://localhost',
        fetchImpl: fixture(
          new Map([
            [
              path,
              (options) =>
                options.method === method
                  ? Response.json({ unsafe: true })
                  : Response.json({ error: 'Sign in' }, { status: 401 }),
            ],
          ]),
          calls,
        ),
      }),
      /unexpected HTTP status/,
    );
    assert.ok(calls.includes(path));
  });
}

for (const suffix of ['/crm/leads', '/crm/leads/import']) {
  test(`smoke fails if anonymous lead intake accepts ${suffix}`, async () => {
    const path = `/api/glyph${suffix}`;
    await assert.rejects(
      runSmoke({
        base: 'http://127.0.0.1:1234',
        fetchImpl: fixture(
          new Map([[path, () => Response.json({ contactId: 'unsafe' })]]),
        ),
      }),
      /unexpected HTTP status/,
    );
  });
}
test('smoke rejects an anonymous Salesforce source refresh', async () => {
  const path = '/api/glyph/crm/salesforce/sync';
  const calls = [];
  await assert.rejects(
    runSmoke({
      base: 'http://127.0.0.1:1234',
      fetchImpl: fixture(
        new Map([
          [path, () => Response.json({ requested: true }, { status: 202 })],
        ]),
        calls,
      ),
    }),
    /unexpected HTTP status/,
  );
  assert.ok(calls.includes(path));
});

for (const header of [
  'authorization',
  'x-user-id',
  'x-owner-id',
  'x-clerk-auth-user-id',
  'x-glyph-test-user',
  'x-test-user',
]) {
  test(`smoke rejects ${header} spoofing on the Salesforce refresh action`, async () => {
    const path = '/api/glyph/crm/salesforce/sync';
    const calls = [];
    await assert.rejects(
      runSmoke({
        base: 'http://127.0.0.1:1234',
        fetchImpl: fixture(
          new Map([
            [
              path,
              (options) =>
                options.headers?.[header]
                  ? Response.json({ requested: true }, { status: 202 })
                  : Response.json({ error: 'Sign in' }, { status: 401 }),
            ],
          ]),
          calls,
        ),
      }),
      /401/,
    );
    assert.ok(calls.includes(path));
  });
}

for (const path of [
  '/api/readyz',
  '/assets/app.js',
  '/glyph-extension.zip',
  '/api/glyph/t/smoke-invalid-token.gif',
  '/api/glyph/l/smoke-invalid-token',
]) {
  test(`smoke rejects missing MIME sniffing protection on ${path}`, async () => {
    const fetchFixture = fixture();
    await assert.rejects(
      runSmoke({
        base: 'http://localhost',
        fetchImpl: async (input, options) => {
          const response = await fetchFixture(input, options);
          if (new URL(input).pathname === path)
            response.headers.delete('x-content-type-options');
          return response;
        },
      }),
      /missing MIME sniffing protection/,
    );
  });
}

test('HTTPS smoke rejects missing HSTS on API responses before accepting readiness', async () => {
  const fetchFixture = fixture(new Map(), [], true);
  await assert.rejects(
    runSmoke({
      base: 'https://glyph.example',
      fetchImpl: async (input, options) => {
        const response = await fetchFixture(input, options);
        if (new URL(input).pathname === '/api/readyz')
          response.headers.delete('strict-transport-security');
        return response;
      },
    }),
    /missing or weakened HSTS/,
  );
});

test('smoke fails if the conversation endpoint accepts anonymous access', async () => {
  const path =
    '/api/glyph/messages/00000000-0000-4000-8000-000000000000/conversation/0';
  await assert.rejects(
    runSmoke({
      base: 'http://127.0.0.1:1234',
      fetchImpl: fixture(new Map([[path, () => Response.json({ items: [] })]])),
    }),
    /401/,
  );
});

test('smoke fails if reply drafting accepts anonymous writes', async () => {
  const path = '/api/glyph/messages/smoke-missing-message/reply';
  await assert.rejects(
    runSmoke({
      base: 'http://127.0.0.1:1234',
      fetchImpl: fixture(
        new Map([
          [path, () => Response.json({ id: 'unsafe' }, { status: 201 })],
        ]),
      ),
    }),
    /401/,
  );
});

test('company smoke fails if a profile edit accepts anonymous writes', async () => {
  const path = '/api/glyph/companies/smoke-company.example';
  await assert.rejects(
    runSmoke({
      base: 'http://127.0.0.1:1234',
      fetchImpl: fixture(
        new Map([
          [
            path,
            (options) =>
              options.method === 'PATCH'
                ? Response.json({ name: 'unsafe' })
                : Response.json({ error: 'Sign in' }, { status: 401 }),
          ],
        ]),
      ),
    }),
    /401/,
  );
});

for (const [path, method] of [
  ['/api/glyph/library', 'POST'],
  ['/api/glyph/library/00000000-0000-4000-8000-000000000000/complete', 'POST'],
  ['/api/glyph/calendar/availability', 'PATCH'],
  ['/api/glyph/calendar/authorization', 'POST'],
  ['/api/glyph/calendar/booking-authorization', 'POST'],
  ['/api/glyph/calendar/booking-offers', 'POST'],
  ['/api/glyph/calendar/slots', 'POST'],
]) {
  test(`Private-write smoke rejects anonymous ${method} ${path}`, async () => {
    await assert.rejects(
      runSmoke({
        base: 'http://127.0.0.1:1234',
        fetchImpl: fixture(
          new Map([
            [
              path,
              (options) =>
                options.method === method
                  ? Response.json({ unsafe: true })
                  : Response.json({ error: 'Sign in' }, { status: 401 }),
            ],
          ]),
        ),
      }),
      /401/,
    );
  });
}

for (const header of ['authorization', 'x-owner-id', 'x-test-user']) {
  test(`company profile smoke detects a write bypass using ${header}`, async () => {
    const path = '/api/glyph/companies/smoke-company.example';
    await assert.rejects(
      runSmoke({
        base: 'http://127.0.0.1:1234',
        fetchImpl: fixture(
          new Map([
            [
              path,
              (options) =>
                options.method === 'PATCH' && options.headers?.[header]
                  ? Response.json({ name: 'unsafe' })
                  : Response.json({ error: 'Sign in' }, { status: 401 }),
            ],
          ]),
        ),
      }),
      /401/,
    );
  });
}

for (const header of ['authorization', 'x-owner-id', 'x-test-user']) {
  test(`reply smoke detects an authentication bypass using ${header}`, async () => {
    const path = '/api/glyph/messages/smoke-missing-message/reply';
    const fetchImpl = fixture(
      new Map([
        [
          path,
          (options) =>
            options.headers?.[header]
              ? Response.json({ id: 'unsafe' }, { status: 201 })
              : Response.json({ error: 'Sign in' }, { status: 401 }),
        ],
      ]),
    );
    await assert.rejects(
      runSmoke({ base: 'http://127.0.0.1:1234', fetchImpl }),
      /401/,
    );
  });
}

function documentFixture(pathname, options, published) {
  const bookingPage = /^\/book\/[A-Za-z0-9_-]{43}$/.test(pathname);
  const devBanner = published
    ? ''
    : '<script src="/@replit/vite-plugin-dev-banner/banner-script.js"></script>';
  return new Response(
    options.method === 'HEAD'
      ? null
      : `<html><div id="root"></div><script src="/assets/app.js"></script>${devBanner}<link rel="stylesheet" href="/assets/app.css"></html>`,
    {
      headers: {
        'content-type': 'text/html',
        ...(published
          ? {
              ...publishedHeaders,
              ...(bookingPage
                ? {
                    'referrer-policy': 'no-referrer',
                    'x-robots-tag': 'noindex, nofollow',
                  }
                : {}),
            }
          : {}),
      },
    },
  );
}

function secureFixtureResponse(response, published) {
  const headers = new Headers(response.headers);
  headers.set('x-content-type-options', 'nosniff');
  if (published)
    headers.set(
      'strict-transport-security',
      'max-age=63072000; includeSubDomains',
    );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function mcpFixture(pathname) {
  const mcpOrigin = 'https://glyph.example';
  if (pathname === '/.well-known/oauth-authorization-server')
    return Response.json({
      issuer: mcpOrigin,
      authorization_endpoint: `${mcpOrigin}/authorize`,
      token_endpoint: `${mcpOrigin}/token`,
      registration_endpoint: `${mcpOrigin}/register`,
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [
        'glyph:read',
        'glyph:activity:read',
        'glyph:sequence:draft',
        'glyph:sequence:enrollments:read',
      ],
    });
  if (pathname === '/.well-known/oauth-protected-resource/api/mcp')
    return Response.json({
      resource: `${mcpOrigin}/api/mcp`,
      authorization_servers: [mcpOrigin],
    });
  if (pathname === '/api/mcp')
    return Response.json(
      { error: 'Unauthorized' },
      {
        status: 401,
        headers: {
          'www-authenticate': `Bearer resource_metadata="${mcpOrigin}/.well-known/oauth-protected-resource/api/mcp"`,
        },
      },
    );
  return null;
}

function apiFixture(pathname) {
  const mcp = mcpFixture(pathname);
  if (mcp) return mcp;
  if (pathname === '/api/healthz') return Response.json({ status: 'ok' });
  if (pathname === '/api/readyz')
    return Response.json(
      { status: 'ready' },
      { headers: { 'cache-control': 'no-store' } },
    );
  if (pathname.startsWith('/api/glyph/t/'))
    return new Response(
      Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(37)]),
      {
        headers: { 'content-type': 'image/gif' },
      },
    );
  if (pathname.startsWith('/api/glyph/l/'))
    return Response.json({ error: 'Not found' }, { status: 404 });
  if (pathname.startsWith('/api/glyph/public/calendar/bookings/'))
    return Response.json(
      { error: 'Not found' },
      {
        status: 404,
        headers: {
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-robots-tag': 'noindex, nofollow',
        },
      },
    );
  return Response.json({ error: 'Sign in' }, { status: 401 });
}

function resourceFixture(pathname, options, published) {
  if (sensitivePublicPaths.includes(pathname))
    return new Response(options.method === 'HEAD' ? null : 'Not found', {
      status: 404,
    });
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/.well-known/oauth-')
  )
    return apiFixture(pathname);
  if (pathname === '/glyph-extension.zip') return new Response(extensionZip());
  if (pathname === '/assets/app.js')
    return new Response('console.log("fixture")', {
      headers: { 'content-type': 'application/javascript' },
    });
  if (pathname === '/assets/app.css')
    return new Response('body{}', { headers: { 'content-type': 'text/css' } });
  if (pathname === '/@replit/vite-plugin-dev-banner/banner-script.js')
    return new Response('void 0', {
      headers: { 'content-type': 'application/javascript' },
    });
  return documentFixture(pathname, options, published);
}

function fixture(overrides = new Map(), calls = [], published = false) {
  return async (input, options = {}) => {
    const { pathname, search } = new URL(input);
    const requestPath = `${pathname}${search}`;
    calls.push(requestPath);
    const response = overrides.has(requestPath)
      ? await overrides.get(requestPath)(options)
      : overrides.has(pathname)
        ? await overrides.get(pathname)(options)
        : resourceFixture(pathname, options, published);
    return secureFixtureResponse(response, published);
  };
}

for (const [path, status] of [
  ['/api/readyz', 'ready'],
  ['/healthz', 'ok'],
]) {
  test(`${path} cannot pass smoke with JSON bytes labeled as HTML`, async () => {
    const fetchImpl = fixture(
      new Map([
        [
          path,
          () =>
            new Response(JSON.stringify({ status }), {
              headers: {
                'content-type': 'text/html',
                'cache-control': 'no-store',
              },
            }),
        ],
      ]),
    );
    await assert.rejects(
      runSmoke({
        base: 'http://127.0.0.1:1234',
        fetchImpl,
        requireWebHealth: true,
      }),
      (error) => error.code === 'ERR_ASSERTION' && error.actual === 'text/html',
    );
  });
}

test('release smoke requires genuine uncached web-health JSON rather than a SPA fallback', async () => {
  const good = () =>
    Response.json(
      { status: 'ok' },
      { headers: { 'cache-control': 'no-store' } },
    );
  await runSmoke({
    base: 'http://127.0.0.1:1234',
    requireWebHealth: true,
    fetchImpl: fixture(new Map([['/healthz', good]])),
  });
  for (const bad of [
    () => new Response('<html>SPA fallback</html>'),
    () => Response.json({ status: 'broken' }),
    () => Response.json({ status: 'ok' }),
    () => new Response('', { status: 503 }),
  ]) {
    await assert.rejects(
      runSmoke({
        base: 'http://127.0.0.1:1234',
        requireWebHealth: true,
        fetchImpl: fixture(new Map([['/healthz', bad]])),
      }),
    );
  }
});

test('HTTPS smoke validates every document with GET and HEAD without skipping API and download checks', async () => {
  const calls = [];
  const heads = [];
  const baseFixture = fixture(new Map(), calls, true);
  await runSmoke({
    base: 'https://glyph.example',
    fetchImpl: (input, options) => {
      if (options.method === 'HEAD') heads.push(new URL(input).pathname);
      return baseFixture(input, options);
    },
  });
  assert.deepEqual(heads, [...pages, ...sensitivePublicPaths]);
  assert.ok(calls.includes('/glyph-extension.zip'));
  assert.ok(calls.includes('/api/glyph/messages'));
});

for (const bypass of ['bearer', 'owner', 'combined']) {
  test(`a ${bypass} authentication bypass fails smoke`, async () => {
    const fetchFixture = fixture();
    await assert.rejects(
      runSmoke({
        base: 'http://localhost',
        fetchImpl: (input, options) => {
          const headers = new Headers(options.headers);
          const bearer = headers.has('authorization');
          const owner = headers.has('x-user-id');
          if (
            new URL(input).pathname === '/api/glyph/messages' &&
            (bypass === 'combined'
              ? bearer && owner
              : bypass === 'bearer'
                ? bearer && !owner
                : owner && !bearer)
          )
            return Response.json({ messages: [] });
          return fetchFixture(input, options);
        },
      }),
      /unexpected HTTP status/,
    );
  });
}

for (const path of sensitivePublicPaths) {
  test(`an exposed ${path} fails published smoke`, async () => {
    const overrides = new Map([
      [path, () => new Response('synthetic configuration')],
    ]);
    await assert.rejects(
      runSmoke({
        base: 'https://glyph.example',
        fetchImpl: fixture(overrides, [], true),
      }),
      /unexpected HTTP status/,
    );
  });
}

test('recognizable credentials in public HTML fail smoke without logging the value', async () => {
  const synthetic = 'sk_' + 'live_' + 'x'.repeat(24);
  const fetchFixture = fixture();
  await assert.rejects(
    runSmoke({
      base: 'http://localhost',
      fetchImpl: async (input, options) => {
        const response = await fetchFixture(input, options);
        if (new URL(input).pathname === '/settings')
          return new Response(`<div id="root">${synthetic}</div>`, {
            headers: {
              'content-type': 'text/html',
              'x-content-type-options': 'nosniff',
            },
          });
        return response;
      },
    }),
    (error) =>
      error.message.includes('Clerk server key') &&
      !error.message.includes(synthetic),
  );
});

for (const name of ['background.js', '.env']) {
  test(`a recognizable credential packaged in extension ${name} fails smoke`, async () => {
    const synthetic = 'GOCSPX-' + 'x'.repeat(24);
    const overrides = new Map([
      [
        '/glyph-extension.zip',
        () => new Response(extensionZip({ [name]: synthetic })),
      ],
    ]);
    await assert.rejects(
      runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
      (error) =>
        error.message.includes('Google client secret') &&
        !error.message.includes(synthetic),
    );
  });
}

test('a HEAD-only policy regression on a deep link fails complete HTTPS smoke', async () => {
  const baseFixture = fixture(new Map(), [], true);
  await assert.rejects(
    runSmoke({
      base: 'https://glyph.example',
      fetchImpl: async (input, options) => {
        const response = await baseFixture(input, options);
        if (options.method === 'HEAD' && new URL(input).pathname === '/gmail')
          response.headers.delete('content-security-policy');
        return response;
      },
    }),
    /\/gmail HEAD: missing CSP/,
  );
});

test('smoke checks pages, assets, download and denies anonymous mailbox access', async () => {
  const calls = [];
  const reports = [];
  await runSmoke({
    base: 'http://localhost',
    fetchImpl: fixture(new Map(), calls),
    report: (row) => reports.push(row),
  });
  assert.ok(calls.includes('/gmail'));
  assert.ok(calls.includes('/system'));
  assert.ok(calls.includes('/api/glyph/system/access'));
  assert.ok(calls.includes('/api/glyph/system/summary'));
  assert.ok(calls.includes('/assets/app.css'));
  assert.ok(calls.includes('/@replit/vite-plugin-dev-banner/banner-script.js'));
  for (const path of [
    '/system',
    '/api/glyph/system/access',
    '/api/glyph/system/summary',
  ]) {
    assert.ok(reports.some((report) => report.path === path));
  }
  assert.equal(calls.filter((path) => path.includes('/t/')).length, 1);
  assert.ok(calls.includes('/api/glyph/t/smoke-invalid-token.gif'));
});

test('MCP smoke discovers scopes and rejects anonymous requests', async () => {
  const calls = [];
  await runSmoke({
    base: 'http://localhost',
    fetchImpl: fixture(new Map(), calls),
  });
  for (const path of [
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-protected-resource/api/mcp',
    '/api/mcp',
  ])
    assert.ok(calls.includes(path), `MCP smoke did not probe ${path}`);
});

test('MCP smoke fails when discovery omits the enrollee-read scope', async () => {
  const path = '/.well-known/oauth-authorization-server';
  const valid = apiFixture(path);
  const metadata = await valid.json();
  metadata.scopes_supported = metadata.scopes_supported.filter(
    (scope) => scope !== 'glyph:sequence:enrollments:read',
  );
  await assert.rejects(
    runSmoke({
      base: 'http://localhost',
      fetchImpl: fixture(new Map([[path, () => Response.json(metadata)]])),
    }),
    /missing required scope glyph:sequence:enrollments:read/,
  );
});

test('MCP smoke fails when an anonymous request is accepted', async () => {
  await assert.rejects(
    runSmoke({
      base: 'http://localhost',
      fetchImpl: fixture(
        new Map([['/api/mcp', () => Response.json({ accepted: true })]]),
      ),
    }),
    /\/api\/mcp: unexpected HTTP status/,
  );
});

for (const resource of ['messages', 'attachments']) {
  test(`anonymous ${resource} detail access cannot pass composer smoke`, async () => {
    const path = `/api/glyph/${resource}/00000000-0000-4000-8000-000000000000`;
    const overrides = new Map([
      [path, () => Response.json({ secret: 'synthetic' })],
    ]);
    await assert.rejects(
      runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
      /unexpected HTTP status/,
    );
  });
}

test('an SPA fallback returned for a missing JavaScript bundle fails smoke', async () => {
  const overrides = new Map([
    [
      '/assets/app.js',
      () =>
        new Response('<html>fallback</html>', {
          headers: { 'content-type': 'text/html' },
        }),
    ],
  ]);
  await assert.rejects(
    runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
    /wrong asset type/,
  );
});

test('anonymous API redirects and accidental access fail smoke instead of appearing healthy', async () => {
  for (const status of [200, 302, 500]) {
    const overrides = new Map([
      ['/api/glyph/messages', () => Response.json({}, { status })],
    ]);
    await assert.rejects(
      runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
      /unexpected HTTP status/,
    );
  }
});

test('an HTML fallback cannot masquerade as an extension download', async () => {
  const overrides = new Map([
    ['/glyph-extension.zip', () => new Response('<html>fallback</html>')],
  ]);
  await assert.rejects(
    runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
    /not a ZIP/,
  );
});

test('a blank frontend shell cannot produce a false-green smoke result', async () => {
  const overrides = new Map([
    [
      '/',
      () =>
        new Response('<html><div id="root"></div></html>', {
          headers: { 'content-type': 'text/html' },
        }),
    ],
  ]);
  await assert.rejects(
    runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
    /No local JavaScript entry/,
  );
});

test('a broken lazy page chunk fails smoke even when entry assets load', async () => {
  const overrides = new Map([
    [
      '/assets/app.js',
      () =>
        new Response('export const page=()=>import("./emails.js")', {
          headers: { 'content-type': 'application/javascript' },
        }),
    ],
    [
      '/assets/emails.js',
      () =>
        new Response('<html>missing page</html>', {
          headers: { 'content-type': 'text/html' },
        }),
    ],
  ]);
  await assert.rejects(
    runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
    /wrong asset type/,
  );
});

test('a truncated ZIP with a valid magic signature cannot pass deployed smoke', async () => {
  const overrides = new Map([
    [
      '/glyph-extension.zip',
      () => new Response(Buffer.from('504b0304', 'hex')),
    ],
  ]);
  await assert.rejects(
    runSmoke({ base: 'http://localhost', fetchImpl: fixture(overrides) }),
    /truncated/,
  );
});

test('the documented edge routing cookie is allowed but auth cookies fail without exposing values', async () => {
  const response = (cookie) =>
    new Response(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(37)]), {
      headers: { 'content-type': 'image/gif', 'set-cookie': cookie },
    });
  const path = '/api/glyph/t/smoke-invalid-token.gif';
  await runSmoke({
    base: 'http://localhost',
    fetchImpl: fixture(
      new Map([[path, () => response('GAESA=synthetic-routing')]]),
    ),
  });
  await assert.rejects(
    runSmoke({
      base: 'http://localhost',
      fetchImpl: fixture(
        new Map([[path, () => response('__session=synthetic-secret')]]),
      ),
    }),
    (error) =>
      error.message.includes('application cookies') &&
      !error.message.includes('synthetic-secret'),
  );
});
