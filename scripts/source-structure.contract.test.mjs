import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'glyph-source-contract-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of [
    'scripts/lib',
    'extensions',
    'lib',
    'artifacts/glyph/src',
    'artifacts/api-server/src',
  ])
    await mkdir(join(root, dir), { recursive: true });
  for (const path of ['check-source-structure.mjs', 'lib/source-structure.mjs'])
    await copyFile(new URL(path, import.meta.url), join(root, 'scripts', path));
  await symlink(
    fileURLToPath(new URL('../node_modules', import.meta.url)),
    join(root, 'node_modules'),
    'dir',
  );
  for (const [dir, entry] of [
    ['glyph', 'main.tsx'],
    ['api-server', 'index.ts'],
  ]) {
    const prefix = join(root, 'artifacts', dir, 'src');
    await writeFile(join(prefix, entry), "import './used';");
    await writeFile(join(prefix, 'used.ts'), 'export const used = true;');
  }
  return root;
}

function run(root) {
  return spawnSync(process.execPath, ['scripts/check-source-structure.mjs'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 15_000,
  });
}

test('the real structure CLI accepts reachable frontend and API modules', async (t) => {
  const result = run(await fixture(t));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /2 Glyph, 2 API/);
});

for (const dir of ['glyph', 'api-server']) {
  test(`the real structure CLI rejects an unreachable ${dir} module`, async (t) => {
    const root = await fixture(t);
    await writeFile(
      join(root, 'artifacts', dir, 'src', 'orphan.ts'),
      'export const abandoned = true;',
    );
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unreachable app production sources/);
    assert.ok(result.stderr.includes(`artifacts/${dir}/src/orphan.ts`));
  });

  test(`the real structure CLI rejects opaque loading in ${dir}`, async (t) => {
    const root = await fixture(t);
    await writeFile(
      join(root, 'artifacts', dir, 'src', 'used.ts'),
      'export const load = (name: string) => import(name);',
    );
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /computed import needs explicit graph support/);
  });
}
