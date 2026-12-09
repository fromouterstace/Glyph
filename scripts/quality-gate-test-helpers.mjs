import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
  chmod,
  mkdir,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { composerSuites } from './lib/composer-test-inventory.mjs';
import { requiredUnitSuites } from './lib/test-policy.mjs';

export async function discoveryWorkspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'glyph-suite-review-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(
    join(root, 'package.json'),
    await readFile(new URL('../package.json', import.meta.url)),
  );
  for (const file of [
    'check-composer-tests.mjs',
    'run-unit-tests.mjs',
    'package.json',
    'lib/composer-test-inventory.mjs',
    'lib/test-policy.mjs',
    'lib/coverage-inventory.mjs',
  ]) {
    const target = join(root, 'scripts', file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await readFile(new URL(file, import.meta.url)));
  }
  for (const file of [
    ...Object.values(composerSuites).flat(),
    ...requiredUnitSuites.map((name) => `scripts/${name}`),
  ]) {
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, '');
  }
  const runner = join(root, 'pnpm');
  await writeFile(
    runner,
    `#!${process.execPath}
const suites = ${JSON.stringify(composerSuites)};
const layer = process.argv.includes('@workspace/glyph') ? 'ui' : 'integration';
process.stdout.write(JSON.stringify(suites[layer].map(file => ({file}))));
`,
  );
  await chmod(runner, 0o755);
  return root;
}

export function runDiscoveryFixture(root, script = 'check-composer-tests.mjs') {
  return spawnSync(process.execPath, [join(root, 'scripts', script)], {
    env: { ...process.env, PATH: `${root}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5_000,
  });
}

export function runLint(filename, input) {
  return spawnSync(
    'pnpm',
    [
      'exec',
      'eslint',
      '--stdin',
      '--stdin-filename',
      filename,
      '--format',
      'json',
    ],
    {
      cwd: new URL('..', import.meta.url),
      input,
      encoding: 'utf8',
      timeout: 20_000,
    },
  );
}

export function testCase(title, lines) {
  return `test(${JSON.stringify(title)}, () => {\n${'  assert.ok(true);\n'.repeat(lines)}});`;
}
