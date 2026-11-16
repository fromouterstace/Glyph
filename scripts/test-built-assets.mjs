import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkBuiltAssets } from './lib/built-assets.mjs';
import { extensionZip } from './tests/helpers/extension-archive.mjs';

async function fixture(t, base = '/') {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-built-assets-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'assets'));
  await writeFile(
    join(directory, 'index.html'),
    `<script src="${base}assets/app.js"></script>`,
  );
  await writeFile(join(directory, 'assets/app.js'), 'import("./page.js")');
  await writeFile(join(directory, 'assets/page.js'), 'export const page=true');
  await writeFile(join(directory, 'glyph-extension.zip'), extensionZip());
  return directory;
}

test('the built artifact gate traverses real lazy chunks under a nonroot base', async (t) => {
  const directory = await fixture(t, '/glyph/');
  const files = [];
  const result = await checkBuiltAssets(directory, '/glyph/', (file) =>
    files.push(file),
  );
  assert.equal(result.extensionVersion, '1.2.3');
  assert.deepEqual(files, ['/glyph/assets/app.js', '/glyph/assets/page.js']);
});

test('the real build CLI fails when a referenced lazy chunk is missing', async (t) => {
  const directory = await fixture(t);
  await rm(join(directory, 'assets/page.js'));
  const result = spawnSync(
    process.execPath,
    [new URL('./check-built-assets.mjs', import.meta.url).pathname, directory],
    { encoding: 'utf8', env: { ...process.env, BASE_PATH: '/' } },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Built artifact gate failed:.*ENOENT/);
});

test('the built artifact gate rejects an invalid packaged extension', async (t) => {
  const directory = await fixture(t);
  await writeFile(join(directory, 'glyph-extension.zip'), Buffer.from('PK'));
  await assert.rejects(checkBuiltAssets(directory), /truncated/);
});

for (const name of ['worker.js', 'orphaned.js']) {
  test(`unreferenced public ${name} is scanned for credentials`, async (t) => {
    const directory = await fixture(t);
    const synthetic = 'ya29.' + 'x'.repeat(32);
    await writeFile(join(directory, 'assets', name), synthetic);
    await assert.rejects(
      checkBuiltAssets(directory),
      (error) =>
        error.message.includes('Google access token') &&
        !error.message.includes(synthetic),
    );
  });
}

test('public source maps cannot silently ship outside the import graph', async (t) => {
  const directory = await fixture(t);
  await writeFile(join(directory, 'assets/private.js.map'), '{}');
  await assert.rejects(checkBuiltAssets(directory), /source map/);
});

test('public assets cannot link outside the reviewed build directory', async (t) => {
  const directory = await fixture(t);
  await symlink('../private-canary.js', join(directory, 'assets/linked.js'));
  await assert.rejects(checkBuiltAssets(directory), /symlink/);
});

for (const file of ['index.html', 'assets/page.js', 'glyph-extension.zip']) {
  test(`recognizable credentials in built ${file} fail without exposing them`, async (t) => {
    const directory = await fixture(t);
    const synthetic = 'sk_' + 'live_' + 'x'.repeat(24);
    const bytes = file.endsWith('.zip')
      ? extensionZip({ 'background.js': synthetic })
      : synthetic;
    await writeFile(join(directory, file), bytes);
    await assert.rejects(
      checkBuiltAssets(directory),
      (error) =>
        error.message.includes('Clerk server key') &&
        !error.message.includes(synthetic),
    );
  });
}
