import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { previewFileSystem } from '../artifacts/glyph/server/preview-files.ts';

const require = createRequire(
  new URL('../artifacts/glyph/package.json', import.meta.url),
);
const { createServer } = await import(require.resolve('vite'));
let workspace, server, origin, root;
const marker = 'preview-private-canary';
const privateFiles = [
  'docs/private.md',
  '.replit',
  '.git/config',
  '.agents/memory/private.md',
  'attached_assets/private.txt',
  'artifacts/api-server/src/private.ts',
  'lib/db/src/private.ts',
  'artifacts/glyph/.env',
  'artifacts/glyph/.env.local',
  'artifacts/glyph/src/private.pem',
  'artifacts/glyph/tests/private.test.ts',
];
const publicFiles = [
  'artifacts/glyph/src/browser.js',
  'lib/api-client-react/src/client.js',
  'node_modules/fixture-dependency/index.js',
  'artifacts/glyph/node_modules/fixture-dependency/index.js',
];

before(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'glyph-preview-security-'));
  root = path.join(workspace, 'artifacts/glyph');
  for (const file of [...privateFiles, ...publicFiles]) {
    const target = path.join(workspace, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(
      target,
      privateFiles.includes(file) ? marker : 'export const browserSafe = true;',
    );
  }
  await writeFile(
    path.join(root, 'index.html'),
    '<html><body>Glyph</body></html>',
  );
  server = await createServer({
    configFile: false,
    envFile: false,
    root,
    cacheDir: path.join(workspace, '.vite-cache'),
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    server: {
      host: '127.0.0.1',
      port: 0,
      hmr: false,
      fs: previewFileSystem(root),
    },
  });
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
});

after(async () => {
  await server?.close();
  if (workspace) await rm(workspace, { recursive: true, force: true });
});

for (const file of privateFiles) {
  test(`Preview cannot serve private fixture ${file}, including raw imports`, async () => {
    for (const query of ['', '?raw', '?raw&import']) {
      const response = await fetch(
        `${origin}/@fs${path.join(workspace, file)}${query}`,
      );
      assert.equal(response.status, 403);
      assert.ok(!(await response.text()).includes(marker));
    }
  });
}

for (const file of publicFiles) {
  test(`Preview still serves required browser source ${file}`, async () => {
    const response = await fetch(
      `${origin}/@fs${path.join(workspace, file)}?raw`,
    );
    assert.equal(response.status, 200);
    assert.match(await response.text(), /browserSafe/);
  });
}

test('the real Glyph Vite configuration installs the restricted filesystem policy', async () => {
  const config = await readFile(
    new URL('../artifacts/glyph/vite.config.ts', import.meta.url),
    'utf8',
  );
  assert.match(config, /fs:\s*previewFileSystem\(import\.meta\.dirname\)/);
});
