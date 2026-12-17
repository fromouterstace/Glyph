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

test('failed extension package parity blocks the main quality chain', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-extension-gate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'pnpm');
  const marker = join(directory, 'tests-started');
  await writeFile(
    executable,
    `#!/bin/sh\ncase "$*" in check:extension) exit 23;; test) touch "${marker}";; esac\nexit 0\n`,
  );
  await chmod(executable, 0o755);
  const { scripts } = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.match(
    scripts['check:extension'],
    /node extensions\/build\.mjs && node scripts\/check-extension-package\.mjs/,
  );
  const result = spawnSync('sh', ['-c', scripts.check], {
    env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 23);
  await assert.rejects(access(marker), { code: 'ENOENT' });
});

test('failed complexity inventory blocks the main quality chain', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-complexity-gate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'pnpm');
  const marker = join(directory, 'lint-started');
  await writeFile(
    executable,
    `#!/bin/sh\ncase "$*" in check:complexity) exit 23;; lint) touch "${marker}";; esac\nexit 0\n`,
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

for (const stage of ['check', 'check:integration', 'check:runtime']) {
  test(`the complete release gate propagates a ${stage} failure`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'glyph-smoke-gate-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const executable = join(directory, 'pnpm');
    await writeFile(
      executable,
      `#!/bin/sh\ncase "$*" in ${stage}) exit 23;; *) exit 0;; esac\n`,
    );
    await chmod(executable, 0o755);
    const { scripts } = JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    );
    const result = spawnSync('sh', ['-c', scripts['check:all']], {
      env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
      encoding: 'utf8',
      timeout: 5_000,
    });
    assert.equal(
      result.status,
      23,
      `A removed or ignored ${stage} gate must not pass.`,
    );
  });
}

test('API type errors block bundling before replacing the last compiled output', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-api-build-gate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, body] of [
    [
      'pnpm',
      'case "$*" in "--dir ../.. run typecheck:libs") stage=libs;; "run typecheck") stage=api;; *) exit 24;; esac; echo "$stage"; test "$stage" != "$FAIL_STAGE" || exit 23',
    ],
    ['node', 'echo bundle'],
  ]) {
    const executable = join(directory, name);
    await writeFile(executable, `#!/bin/sh\n${body}\n`);
    await chmod(executable, 0o755);
  }
  const { scripts } = JSON.parse(
    await readFile(
      new URL('../artifacts/api-server/package.json', import.meta.url),
      'utf8',
    ),
  );
  for (const stage of ['none', 'libs', 'api']) {
    const result = spawnSync('sh', ['-c', scripts['build:artifact']], {
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        FAIL_STAGE: stage,
      },
      encoding: 'utf8',
      timeout: 5_000,
    });
    assert.equal(result.status, stage === 'none' ? 0 : 23);
    assert.deepEqual(
      result.stdout.trim().split('\n'),
      stage === 'none'
        ? ['libs', 'api', 'bundle']
        : stage === 'libs'
          ? ['libs']
          : ['libs', 'api'],
    );
  }
});

test('broken asset or production-header checks prevent a successful frontend artifact build', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-artifact-gate-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, body] of [
    ['node', 'case "$1" in *"$FAIL_GATE") exit 23;; *) exit 0;; esac'],
    ['vite', 'exit 0'],
  ]) {
    const executable = join(directory, name);
    await writeFile(executable, `#!/bin/sh\n${body}\n`);
    await chmod(executable, 0o755);
  }
  const { scripts } = JSON.parse(
    await readFile(
      new URL('../artifacts/glyph/package.json', import.meta.url),
      'utf8',
    ),
  );
  for (const gate of ['check-built-assets.mjs', 'check-web-server.mjs']) {
    const result = spawnSync('sh', ['-c', scripts['build:artifact']], {
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        FAIL_GATE: gate,
      },
      encoding: 'utf8',
      timeout: 5_000,
    });
    assert.equal(result.status, 23, gate);
  }
});
