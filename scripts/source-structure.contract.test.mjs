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
  assert.match(result.stdout, /0 production value-import cycles/);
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

  test(`the real structure CLI rejects value cycles in ${dir}`, async (t) => {
    const root = await fixture(t);
    const prefix = join(root, 'artifacts', dir, 'src');
    await writeFile(join(prefix, 'used.ts'), "import './peer';");
    await writeFile(join(prefix, 'peer.ts'), "import './used';");
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Runtime value-import cycles/);
    assert.match(result.stderr, /used\.ts[\s\S]*peer\.ts[\s\S]*used\.ts/);
  });
}

test('the real structure CLI resolves frontend aliases and allows type-only cycles', async (t) => {
  const root = await fixture(t);
  const glyph = join(root, 'artifacts/glyph');
  await writeFile(
    join(glyph, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: { '@/*': ['src/*'] },
      },
    }),
  );
  await writeFile(
    join(glyph, 'src/main.tsx'),
    "import type { Used } from '@/used'; export const main = true;",
  );
  await writeFile(
    join(glyph, 'src/used.ts'),
    "import type { Main } from './peer'; export type Used = Main;",
  );
  await writeFile(
    join(glyph, 'src/peer.ts'),
    "import type { Used } from '@/used'; export type Main = Used;",
  );
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
});

test('the real structure CLI follows literal dynamic imports and re-exports', async (t) => {
  const root = await fixture(t);
  const glyph = join(root, 'artifacts/glyph/src');
  await writeFile(
    join(glyph, 'main.tsx'),
    "export { used } from './barrel'; const lazy = import('./lazy');",
  );
  await writeFile(join(glyph, 'barrel.ts'), "export { used } from './used';");
  await writeFile(join(glyph, 'lazy.ts'), 'export const lazy = true;');
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
});
