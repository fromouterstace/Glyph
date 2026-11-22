import test from 'node:test';
import assert from 'node:assert/strict';
import { assertExtensionArchive } from './lib/extension-archive.mjs';
import { extensionZip } from './tests/helpers/extension-archive.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a complete extension archive has a readable manifest and every runtime entrypoint', () => {
  assert.equal(assertExtensionArchive(extensionZip()).version, '1.2.3');
});

test('ZIP source parity rejects valid but stale compose code and manifest versions', () => {
  const zip = extensionZip();
  assert.equal(
    assertExtensionArchive(
      zip,
      new Map([['gmail.js', Buffer.from('// compose')]]),
    ).version,
    '1.2.3',
  );
  for (const [name, expected] of [
    ['gmail.js', '// newer compose behavior'],
    ['manifest.json', '{"version":"9.9.9"}'],
    ['missing.js', '// required'],
  ])
    assert.throws(
      () => assertExtensionArchive(zip, new Map([[name, expected]])),
      /differs from reviewed source/,
    );
});

test('ZIP magic alone and truncated archives do not prove a downloadable extension', () => {
  const zip = extensionZip();
  for (const bytes of [Buffer.from('504b0304', 'hex'), zip.subarray(0, -10)])
    assert.throws(() => assertExtensionArchive(bytes));
});

test('package smoke CLI rejects a structurally valid stale archive', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-stale-extension-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const archive = join(directory, 'glyph-extension.zip');
  await writeFile(archive, extensionZip());
  const result = spawnSync(
    process.execPath,
    [
      new URL('./check-extension-package.mjs', import.meta.url).pathname,
      archive,
    ],
    { encoding: 'utf8', timeout: 5000 },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /differs from reviewed source/);
  assert.doesNotMatch(result.stdout, /ZIP matched/);
});

test('missing runtime files and invalid manifests fail archive verification', () => {
  for (const overrides of [
    { 'bridge.js': null },
    { 'gmail.css': '' },
    { 'manifest.json': '<html>fallback</html>' },
    {
      'manifest.json': JSON.stringify({
        manifest_version: 2,
        version: '1.0.0',
      }),
    },
    { '../unsafe.js': '// unsafe' },
  ])
    assert.throws(() => assertExtensionArchive(extensionZip(overrides)));
});

test('corrupted bytes and a mismatched central directory cannot pass ZIP smoke', () => {
  const zip = extensionZip();
  const body = zip.indexOf(Buffer.from('// compose'));
  zip[body] ^= 1;
  assert.throws(() => assertExtensionArchive(zip), /checksum/);
  const missingDirectory = extensionZip();
  missingDirectory.writeUInt32LE(0, missingDirectory.length - 6);
  assert.throws(() => assertExtensionArchive(missingDirectory), /bounds/);
});
