import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createProductionApp } from '../artifacts/glyph/server/app.mjs';
import { assertDocumentSecurity } from './lib/document-security.mjs';
import { checkSmokeAssets, entryAssets } from './lib/smoke-assets.mjs';
import { assertExtensionArchive } from './lib/extension-archive.mjs';
import { pages } from './lib/smoke-checks.mjs';

const basePath = process.env.BASE_PATH || '/';
const server = createServer(
  createProductionApp({ root: process.argv[2], basePath }),
);
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const read = async (path, status) => {
    const response = await fetch(origin + path, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, status, `${path}: unexpected status`);
    return {
      response,
      body: Buffer.from(await response.arrayBuffer()),
      done: () => {},
    };
  };
  let shell;
  for (const path of [...pages, '/index.html']) {
    const target = basePath + path.slice(1);
    const result = await read(target, 200);
    assertDocumentSecurity(result.response.headers, target);
    assert.match(result.body.toString(), /id=["']root["']/);
    const head = await fetch(origin + target, {
      method: 'HEAD',
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(head.status, 200);
    assertDocumentSecurity(head.headers, target);
    if (path === '/') shell = result.body.toString();
  }
  await checkSmokeAssets(entryAssets(shell, origin), read);
  // PDF workers are URL assets, not static JS imports in the entry graph.
  // Exercise the actual built asset through the hardened production server.
  const root = resolve(process.argv[2]);
  const manifest = JSON.parse(
    await readFile(resolve(root, '.vite/manifest.json'), 'utf8'),
  );
  const pdfViewer = manifest['src/components/library-pdf-preview.tsx'];
  assert.ok(
    pdfViewer?.isDynamicEntry,
    'Private PDF rendering must remain lazy-loaded.',
  );
  const workers = (await readdir(resolve(root, 'assets'))).filter((name) =>
    /^pdf\.worker\.min-[\w-]+\.js$/.test(name),
  );
  assert.equal(
    workers.length,
    1,
    'Exactly one bundled matching PDF worker is required.',
  );
  const worker = await read(`${basePath}assets/${workers[0]}`, 200);
  assert.match(worker.response.headers.get('content-type'), /javascript/);
  assert.equal(
    worker.response.headers.get('x-content-type-options'),
    'nosniff',
  );
  assert.match(worker.response.headers.get('cache-control'), /immutable/);
  assert.ok(worker.body.length > 0, 'PDF worker cannot be empty.');
  const zip = await read(`${basePath}glyph-extension.zip`, 200);
  assertExtensionArchive(zip.body);
  await read(`${basePath}assets/missing-page.js`, 404);
  await read(`${basePath}api/__clerk/v1/environment`, 404);
  console.log(
    'Production web HTTP gate passed: document headers, routes, assets and extension ZIP.',
  );
} finally {
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeIdleConnections();
  });
}
