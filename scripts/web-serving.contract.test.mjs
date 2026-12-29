import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import {
  createProductionApp,
  documentHeaders,
} from '../artifacts/glyph/server/app.mjs';
import { productionWebFixture } from './tests/helpers/production-web.mjs';
import { assertDocumentSecurity } from './lib/document-security.mjs';
import { assertExtensionArchive } from './lib/extension-archive.mjs';
import { pages } from './lib/smoke-checks.mjs';

test('production blocks inline handlers and stages a no-eval script policy without reporting private URLs', async (t) => {
  const web = await productionWebFixture(t);
  for (const path of ['/', '/sign-in', `/book/${'A'.repeat(43)}`]) {
    for (const method of ['GET', 'HEAD']) {
      const response = await web.fetch(path, { method });
      assert.match(
        response.headers.get('content-security-policy'),
        /script-src-attr 'none'/,
      );
      const candidate = response.headers.get(
        'content-security-policy-report-only',
      );
      assert.equal(
        response.headers.get('content-security-policy'),
        "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; script-src-attr 'none'; font-src 'self'",
      );
      for (const directive of [
        "default-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self'",
        "frame-src 'self' https://challenges.cloudflare.com",
        "worker-src 'self' blob:",
        "form-action 'self'",
      ])
        assert.ok(
          candidate.includes(directive),
          `Missing CSP candidate: ${directive}`,
        );
      assert.match(
        candidate,
        /script-src 'self' https:\/\/challenges\.cloudflare\.com https:\/\/replit-cdn\.com https:\/\/i\.replit\.com/,
      );
      assert.doesNotMatch(
        candidate,
        /unsafe-eval|script-src[^;]*unsafe-inline|report-uri|report-to/,
      );
      assert.match(candidate, /connect-src 'self'/);
      assert.match(
        candidate,
        /connect-src 'self' https:\/\/challenges\.cloudflare\.com https:\/\/replit\.com https:\/\/i\.replit\.com/,
      );
    }
  }
});

test('production styles do not request third-party font providers', async () => {
  const css = await readFile(
    new URL('../artifacts/glyph/src/index.css', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(css, /@import\s+url\(\s*['"]https?:/i);
  assert.match(documentHeaders['Content-Security-Policy'], /font-src 'self'/);
  assert.doesNotMatch(
    documentHeaders['Content-Security-Policy-Report-Only'],
    /fonts\.(?:googleapis|gstatic)\.com/,
  );
});

test('web startup probe is JSON, uncached and independent of SPA routing', async (t) => {
  const manifest = await readFile(
    new URL(
      '../artifacts/glyph/.replit-artifact/artifact.toml',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(
    manifest,
    /\[services\.production\.health\.startup\]\s+path = "\/healthz"/,
  );
  const web = await productionWebFixture(t, '/glyph/');
  const response = await web.fetch('/glyph/healthz');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { status: 'ok' });
  const head = await web.fetch('/glyph/healthz', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(
    (await web.fetch('/glyph/healthz', { method: 'POST' })).status,
    405,
  );
});

test('real production GET and HEAD document responses carry every security policy on both hosts', async (t) => {
  const web = await productionWebFixture(t);
  for (const host of ['glyph.rocks', 'glyph-mail.replit.app']) {
    for (const path of [...pages, '/index.html', '/sign-in/sso-callback']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await web.fetch(path, { method, headers: { host } });
        assert.equal(response.status, 200);
        assertDocumentSecurity(response.headers, path);
        assert.equal(response.headers.get('x-powered-by'), null);
        const body = await response.text();
        if (method === 'GET') assert.match(body, /id="root"/);
        else assert.equal(body, '');
      }
    }
  }
});

test('public booking pages never expose their bearer token as a referrer or to indexing', async (t) => {
  const web = await productionWebFixture(t);
  const path = `/book/${'A'.repeat(43)}?slot=2026-11-16T17%3A00%3A00.000Z`;
  const response = await web.fetch(path);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await response.text(), /id="root"/);
});

test('hashed JS and CSS retain correct types and immutable caching; downloads remain usable', async (t) => {
  const web = await productionWebFixture(t);
  for (const [path, type] of [
    ['/assets/app-abcdefgh.js', /javascript/],
    ['/assets/app-abcdefgh.css', /text\/css/],
  ]) {
    const response = await web.fetch(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), type);
    assert.equal(
      response.headers.get('cache-control'),
      'public, max-age=31536000, immutable',
    );
    assert.ok((await response.arrayBuffer()).byteLength);
  }
  const zip = await web.fetch('/glyph-extension.zip');
  assert.equal(zip.headers.get('cache-control'), 'no-store');
  assertExtensionArchive(Buffer.from(await zip.arrayBuffer()));
});

test('missing assets, API routes, source maps, hidden files and encoded traversal never return the shell', async (t) => {
  const web = await productionWebFixture(t);
  for (const path of [
    '/assets/missing.js',
    '/assets/missing',
    '/api/glyph/messages',
    '/api/__clerk/v1/environment',
    '/api/glyph/gmail/oauth/callback',
    '/assets/private.js.map',
    '/.env',
    '/%2eenv',
    '/%2e%2e%2f.env',
    '/.git/config',
    '/package.json',
    '/assets/package.json',
    '/server.mjs',
    '/missing.zip',
    '/companies/.env',
    '/companies/example.com/private.js',
    '/companies/example.com/.git/config',
    '/companies/bad..domain',
  ]) {
    for (const method of ['GET', 'HEAD']) {
      const response = await web.fetch(path, { method });
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.doesNotMatch(
        await response.text(),
        /id="root"|synthetic-private|synthetic.*source/,
      );
    }
  }
  assert.equal((await web.fetch('/%ZZ')).status, 400);
  const post = await web.fetch('/emails', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});

test('unlisted extensionless files never replace the empty app shell', async (t) => {
  const web = await productionWebFixture(t);
  const response = await web.fetch('/credentials');
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /id="root"/);
  assert.doesNotMatch(body, /synthetic-private/);
});

test('allowlisted root resources remain available under an artifact prefix', async (t) => {
  const web = await productionWebFixture(t, '/glyph/');
  for (const path of ['favicon.svg', 'logo.svg', 'robots.txt', 'index.html']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await web.fetch(`/glyph/${path}`, { method });
      assert.equal(response.status, 200, path);
      if (method === 'HEAD') assert.equal(await response.text(), '');
    }
  }
});

test('nonroot artifact paths work without serving the shell outside that prefix', async (t) => {
  const web = await productionWebFixture(t, '/glyph/');
  for (const path of ['/glyph/', '/glyph/emails/message-id', '/glyph/gmail']) {
    const response = await web.fetch(path);
    assert.equal(response.status, 200);
    assertDocumentSecurity(response.headers, path);
    assert.match(await response.text(), /src="\/glyph\/assets/);
  }
  assert.equal((await web.fetch('/emails')).status, 404);
  assert.equal((await web.fetch('/glyph/assets/app-abcdefgh.js')).status, 200);
  assert.throws(
    () => createProductionApp({ root: web.root, basePath: 'invalid' }),
    /base path/,
  );
});

test('deployment and build commands cannot silently revert to headerless static serving', async () => {
  const artifact = await readFile(
    new URL(
      '../artifacts/glyph/.replit-artifact/artifact.toml',
      import.meta.url,
    ),
    'utf8',
  );
  assert.doesNotMatch(
    artifact,
    /serve\s*=\s*"static"|publicDir\s*=|production\.rewrites/,
  );
  assert.match(artifact, /node",\s*"artifacts\/glyph\/server\/start\.mjs/);
  assert.match(
    artifact,
    /\[services\.development\]\s+run = "pnpm --filter @workspace\/glyph run dev"/,
  );
  const { scripts } = JSON.parse(
    await readFile(
      new URL('../artifacts/glyph/package.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(scripts.serve, 'node server/start.mjs');
  assert.match(
    scripts['build:artifact'],
    /&& node ..\/..\/scripts\/check-web-server\.mjs dist\/public$/,
  );
});

test('development and preview Vite servers retain the no-sniff response header', async () => {
  const config = await readFile(
    new URL('../artifacts/glyph/vite.config.ts', import.meta.url),
    'utf8',
  );
  assert.match(config, /name: 'glyph-dev-no-sniff',\s+enforce: 'pre'/);
  assert.equal(
    [...config.matchAll(/setHeader\('X-Content-Type-Options', 'nosniff'\)/g)]
      .length,
    1,
  );
  assert.match(
    config,
    /configureServer\(server\)\s*{\s*addNoSniffHeader\(server\);\s*}/,
  );
  assert.match(
    config,
    /configurePreviewServer\(server\)\s*{\s*addNoSniffHeader\(server\);\s*}/,
  );
  const server = /server:\s*{([\s\S]*?)\n {2}},\n {2}preview:/.exec(
    config,
  )?.[1];
  const preview = /preview:\s*{([\s\S]*?)\n {2}},/.exec(config)?.[1];
  for (const [name, source] of [
    ['development', server],
    ['preview', preview],
  ]) {
    assert.ok(source, `Missing Vite ${name} configuration`);
    assert.match(
      source,
      /headers:\s*{\s*['"]X-Content-Type-Options['"]:\s*['"]nosniff['"]\s*}/,
      `Vite ${name} responses must be protected from MIME sniffing`,
    );
  }
});

test('built assets are served compressed only to clients that accept it', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'glyph-compressed-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'index.html'), '<!doctype html>');
  const body = 'export const glyph = 1;\n'.repeat(200);
  await writeFile(join(root, 'assets', 'app-abcdefgh.js'), body);
  execFileSync(process.execPath, [
    fileURLToPath(
      new URL('../artifacts/glyph/server/compress.mjs', import.meta.url),
    ),
    root,
  ]);
  const server = createProductionApp({ root }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  // node:http leaves the body encoded, unlike fetch.
  const request = (path, encoding) =>
    new Promise((resolve, reject) =>
      get(
        {
          port: server.address().port,
          path,
          headers: { 'accept-encoding': encoding },
        },
        (response) => {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () =>
            resolve({ response, bytes: Buffer.concat(chunks) }),
          );
        },
      ).on('error', reject),
    );
  for (const [accept, encoding, decode] of [
    ['br, gzip', 'br', brotliDecompressSync],
    ['gzip', 'gzip', gunzipSync],
    ['identity', undefined, (bytes) => bytes],
  ]) {
    const { response, bytes } = await request(
      '/assets/app-abcdefgh.js?v=1',
      accept,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['content-encoding'], encoding);
    assert.match(response.headers['content-type'], /javascript/);
    assert.match(response.headers['cache-control'], /immutable/);
    assert.equal(response.headers.vary, 'Accept-Encoding');
    assert.equal(decode(bytes).toString(), body);
  }
  const direct = await request('/assets/app-abcdefgh.js.br', 'br');
  assert.equal(direct.response.statusCode, 404);
});
