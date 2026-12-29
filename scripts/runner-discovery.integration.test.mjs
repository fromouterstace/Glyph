import test from 'node:test';
import assert from 'node:assert/strict';
import {
  access,
  chmod,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  discoveryWorkspace,
  runDiscoveryFixture,
} from './quality-gate-test-helpers.mjs';

test('the UI test entrypoint overrides inherited production mode', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-test-mode-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'vitest');
  await writeFile(executable, '#!/bin/sh\nprintf "%s" "$NODE_ENV"\n');
  await chmod(executable, 0o755);
  const { scripts } = JSON.parse(
    await readFile(
      new URL('../artifacts/glyph/package.json', import.meta.url),
      'utf8',
    ),
  );
  const result = spawnSync('sh', ['-c', scripts.test], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PATH: `${directory}:${process.env.PATH}`,
    },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'test');
});

test('the composer discovery CLI fails when a configured runner omits its suites', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-composer-gate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'pnpm');
  await writeFile(executable, '#!/bin/sh\nprintf "[]"\n');
  await chmod(executable, 0o755);
  const result = spawnSync(
    process.execPath,
    [new URL('./check-composer-tests.mjs', import.meta.url).pathname],
    {
      env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
      encoding: 'utf8',
      timeout: 5_000,
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Required composer ui suites missing/);
});

test('the real discovery CLI accepts a fully reviewed isolated workspace', async (t) => {
  const root = await discoveryWorkspace(t);
  const result = runDiscoveryFixture(root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /All maintained UI\/service suites/);
});

for (const [file, reason] of [
  [
    'artifacts/glyph/tests/unreviewed.test.tsx',
    /Unreviewed ui regression suites/,
  ],
  [
    'scripts/tests/unreviewed.integration.test.mjs',
    /Unreviewed integration regression suites/,
  ],
  [
    'scripts/unreviewed.contract.test.mjs',
    /Dedicated suites need a reviewed runner/,
  ],
]) {
  test(`the real discovery CLI rejects unreviewed filesystem suite ${file}`, async (t) => {
    const root = await discoveryWorkspace(t);
    await writeFile(join(root, file), '');
    const result = runDiscoveryFixture(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, reason);
  });
}

test('the real unit CLI rejects an unreviewed suite before launching tests', async (t) => {
  const root = await discoveryWorkspace(t);
  await writeFile(join(root, 'scripts/test-unreviewed.mjs'), '');
  const result = runDiscoveryFixture(root, 'run-unit-tests.mjs');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /need regression inventory review/);
});

for (const [runner, removed] of [
  ['check', 'check:gates'],
  ['check:all', 'check:runtime'],
]) {
  test(`the real discovery preflight rejects a removed ${removed} stage`, async (t) => {
    const root = await discoveryWorkspace(t);
    const path = join(root, 'package.json');
    const manifest = JSON.parse(await readFile(path, 'utf8'));
    manifest.scripts[runner] = manifest.scripts[runner]
      .split(' && ')
      .filter((command) => command !== `pnpm ${removed}`)
      .join(' && ');
    await writeFile(path, JSON.stringify(manifest));
    const result = runDiscoveryFixture(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /required gate/);
  });
}

test('the fast gate propagates a composer inventory failure before running tests', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-composer-preflight-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'pnpm');
  await writeFile(
    executable,
    '#!/bin/sh\ncase "$*" in check:composer) exit 23;; *) exit 0;; esac\n',
  );
  await chmod(executable, 0o755);
  const { scripts } = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const result = spawnSync('sh', ['-c', scripts.check], {
    env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 23);
});

test('a documentation failure stops the real fast gate before lint and tests', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-docs-preflight-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'pnpm');
  const marker = join(directory, 'later-stage');
  await writeFile(
    executable,
    `#!/bin/sh\ncase "$*" in check:database) exit 0;; check:docs) exit 23;; *) touch "${marker}"; exit 0;; esac\n`,
  );
  await chmod(executable, 0o755);
  const { scripts } = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const result = spawnSync('sh', ['-c', scripts.check], {
    env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 23);
  await assert.rejects(access(marker), { code: 'ENOENT' });
});

test('an orphan-source failure stops the fast gate before lint and tests', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-structure-preflight-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'pnpm');
  const marker = join(directory, 'later-stage');
  await writeFile(
    executable,
    `#!/bin/sh\ncase "$*" in check:database|check:docs|check:anthropic-skills) exit 0;; check:structure) exit 23;; *) touch "${marker}"; exit 0;; esac\n`,
  );
  await chmod(executable, 0o755);
  const { scripts } = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const result = spawnSync('sh', ['-c', scripts.check], {
    env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 23);
  await assert.rejects(access(marker), { code: 'ENOENT' });
});

test('every integration-stage failure prevents a green chained database gate', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-integration-gate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, boundary] of [
    ['tsx', 'database'],
    ['pnpm', '$1'],
  ]) {
    const executable = join(directory, name);
    await writeFile(
      executable,
      `#!/bin/sh\nboundary=${boundary}\nprintf "%s\\n" "$boundary"\n[ "$boundary" != "$FAIL_BOUNDARY" ] || exit 23\n`,
    );
    await chmod(executable, 0o755);
  }
  const { scripts } = JSON.parse(
    await readFile(new URL('./package.json', import.meta.url), 'utf8'),
  );
  const boundaries = [
    'database',
    'test:alert-queue',
    'test:services',
    'test:process',
  ];
  for (const [index, boundary] of boundaries.entries()) {
    const result = spawnSync('sh', ['-c', scripts['test:integration']], {
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        FAIL_BOUNDARY: boundary,
      },
      encoding: 'utf8',
      timeout: 5_000,
    });
    assert.equal(result.status, 23);
    assert.deepEqual(
      result.stdout.trim().split('\n'),
      boundaries.slice(0, index + 1),
    );
  }
});
