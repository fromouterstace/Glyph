import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  readFile,
  writeFile,
  chmod,
  rm,
  access,
  mkdir,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { composerSuites } from './lib/composer-test-inventory.mjs';
import { requiredUnitSuites } from './lib/test-policy.mjs';

async function discoveryWorkspace(t) {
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
    ...requiredUnitSuites.map((file) => `scripts/${file}`),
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

function runDiscoveryFixture(root, script = 'check-composer-tests.mjs') {
  return spawnSync(process.execPath, [join(root, 'scripts', script)], {
    env: { ...process.env, PATH: `${root}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5_000,
  });
}

function runLint(filename, input) {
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

function testCase(title, lines) {
  return `test(${JSON.stringify(title)}, () => {\n${'  assert.ok(true);\n'.repeat(lines)}});`;
}

test('the exact complexity ceiling is 12 across product, extension, sandbox and tooling', async () => {
  const eslint = new ESLint();
  const branches = (count) =>
    Array.from(
      { length: count },
      (_, n) => `if (x === ${n}) return ${n};`,
    ).join(' ');
  const source = [
    `export function accepted(x) { ${branches(11)} return -1; }`,
    `export function rejected(x) { ${branches(12)} return -1; }`,
    `export function modifiedSwitch(x) { switch(x) {
      ${Array.from({ length: 14 }, (_, n) => `case ${n}: return ${n};`).join(' ')}
      default: return -1; } }`,
  ].join('\n');
  for (const filePath of [
    'artifacts/api-server/src/lib/mime-message.ts',
    'artifacts/glyph/src/lib/glyph.ts',
    'lib/api-client-react/src/custom-fetch.ts',
    'extensions/glyph-gmail/background.js',
    'artifacts/mockup-sandbox/src/components/ui/chart.tsx',
    'scripts/lib/source-structure.mjs',
  ]) {
    const input =
      filePath.endsWith('.js') || filePath.endsWith('.mjs')
        ? source
        : source.replace(/function (\w+)\(x\)/g, 'function $1(x: number)');
    const [result] = await eslint.lintText(input, { filePath });
    assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
    const findings = result.messages.filter(
      ({ ruleId }) => ruleId === 'complexity',
    );
    assert.equal(findings.length, 1, filePath);
    assert.match(
      findings[0].message,
      /rejected.*complexity of 13.*12/,
      filePath,
    );
    assert.equal(findings[0].severity, 2, filePath);
  }
});

test('frontend type-aware Promise and complexity gates reject unsafe code', () => {
  const filename = 'artifacts/glyph/src/lib/glyph.ts';
  const source = [
    'export function floating() { Promise.resolve(); }',
    'export function badTimer() { setTimeout(async () => {}, 1); }',
    'export async function notThenable() { await 42; }',
    `export function tooComplex(x: number) { ${Array.from({ length: 21 }, (_, n) => `if (x === ${n}) return ${n};`).join(' ')} return -1; }`,
  ].join('\n');
  const result = runLint(filename, source);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const messages = JSON.parse(result.stdout)[0].messages;
  for (const ruleId of [
    '@typescript-eslint/no-floating-promises',
    '@typescript-eslint/no-misused-promises',
    '@typescript-eslint/await-thenable',
    'complexity',
  ]) {
    assert.ok(
      messages.some((m) => m.ruleId === ruleId && m.severity === 2),
      `${ruleId} must fail lint`,
    );
  }
});

test('sequence owner-bound modules inherit the raw database ban', async () => {
  const engine = new ESLint({
    cwd: fileURLToPath(new URL('..', import.meta.url)),
  });
  const files = [
    'lib/crm',
    'lib/crm-lead-intake',
    'routes/glyph-crm',
    'lib/slack-settings',
    'lib/salesforce-settings',
    'routes/glyph-slack',
    'routes/glyph-salesforce',
    'lib/sequences',
    'lib/sequence-enrollment',
    'lib/sequence-dispatch',
    'lib/sequence-replies',
    'lib/web-send-submission',
    'routes/glyph-sequences',
  ];
  for (const file of files) {
    const [result] = await engine.lintText(
      "import {db} from '@workspace/db'; void db;",
      {
        filePath: `artifacts/api-server/src/${file}.ts`,
      },
    );
    assert.ok(
      result.messages.some(
        (message) => message.ruleId === 'no-restricted-imports',
      ),
      file,
    );
  }
});

test('owner-scoped modules cannot reintroduce named, aliased, namespace or dynamic raw database access', () => {
  const filename = 'artifacts/api-server/src/lib/message-signal-queries.ts';
  const sources = [
    "import { db } from '@workspace/db'; export const query = db;",
    "import { pool as raw } from '@workspace/db'; export const query = raw;",
    "import * as raw from '@workspace/db'; export const query = raw;",
    "import raw from '@workspace/db'; export const query = raw;",
    "export const query = () => import('@workspace/db');",
    "export const query = () => import('@workspace/' + 'db');",
    "export { db as raw } from '@workspace/db';",
    "import pg from 'pg'; export const query = pg;",
    "import { drizzle } from 'drizzle-orm/node-postgres'; export const query = drizzle;",
  ];
  // Share TypeScript project startup across negative controls. Each line must
  // independently trigger an ownership-boundary rule, not an unrelated error.
  const source = sources
    .map((value, index) =>
      value.replace(/\b(raw|query)\b/g, (name) => `${name}${index}`),
    )
    .join('\n');
  const result = runLint(filename, source);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const messages = JSON.parse(result.stdout)[0].messages;
  for (let index = 0; index < sources.length; index++) {
    assert.ok(
      messages.some(
        (message) =>
          message.line === index + 1 &&
          ['no-restricted-imports', 'no-restricted-syntax'].includes(
            message.ruleId,
          ),
      ),
      result.stdout,
    );
  }
  const safe = runLint(
    filename,
    "export { glyphMessages } from '@workspace/db';",
  );
  assert.equal(safe.status, 0, safe.stdout + safe.stderr);
});

function sizePolicySource(maximum) {
  return [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    testCase('within the layer budget', maximum - 10),
    testCase('over the layer budget', maximum + 10),
    '',
  ].join('\n');
}

test('the coverage inventory CLI rejects a report with omitted critical sources', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-inventory-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const report = join(directory, 'incomplete.lcov');
  await writeFile(report, 'SF:irrelevant.ts\nLF:1\nLH:1\nend_of_record\n');
  const result = spawnSync(
    process.execPath,
    [
      new URL('./check-coverage-inventory.mjs', import.meta.url).pathname,
      report,
    ],
    { encoding: 'utf8', timeout: 5_000 },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Critical coverage sources missing/);
});

test('release lint rejects skipped tests, option-based skips, and chained focus', () => {
  const result = runLint(
    'scripts/test-injected-policy.mjs',
    "import test from 'node:test';\n" +
      "test.skip('disabled', () => {});\n" +
      "test('disabled', {skip: true}, () => {});\n" +
      "test.only.each([])('focused', () => {});\n",
  );
  assert.equal(result.status, 1, 'Disabled or focused cases must fail lint.');
  const findings = JSON.parse(result.stdout).flatMap((file) => file.messages);
  assert.equal(
    findings.filter((finding) => finding.ruleId === 'no-restricted-syntax')
      .length,
    3,
    'Every supported test-hiding syntax must be rejected, including chained calls.',
  );
});

test('lint enforces the 50/100/150/200-line budgets by test layer', () => {
  const layers = [
    ['scripts/test-unit-budget.mjs', 50, 'unit'],
    ['scripts/budget.contract.test.mjs', 100, 'contract'],
    ['scripts/tests/budget.integration.test.mjs', 150, 'integration'],
    ['scripts/tests/budget.e2e.test.mjs', 200, 'end-to-end'],
  ];
  for (const [filename, maximum, layer] of layers) {
    const result = runLint(filename, sizePolicySource(maximum));
    assert.equal(result.status, 1, `${layer} over-budget case must fail lint.`);
    const messages = JSON.parse(result.stdout).flatMap((file) => file.messages);
    assert.deepEqual(
      messages.map((message) => message.ruleId),
      ['max-lines-per-function'],
      `${layer} under-budget case must pass; only the oversized case should fail.`,
    );
  }
});

for (const relative of [
  '../package.json',
  '../artifacts/glyph/package.json',
  '../artifacts/api-server/package.json',
]) {
  test(`${relative}: failed preflight prevents the artifact build`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'glyph-gate-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const executable = join(directory, 'pnpm');
    const marker = join(directory, 'built');
    await writeFile(
      executable,
      `#!/bin/sh\ncase "$*" in *check*) exit 23;; esac\n touch "${marker}"\n`,
    );
    await chmod(executable, 0o755);
    const { scripts } = JSON.parse(
      await readFile(new URL(relative, import.meta.url), 'utf8'),
    );
    const result = spawnSync('sh', ['-c', scripts.build], {
      env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
      encoding: 'utf8',
      timeout: 5_000,
    });
    assert.equal(
      result.status,
      23,
      'Build must propagate the failed preflight exit code.',
    );
    await assert.rejects(access(marker), { code: 'ENOENT' });
  });
}

test('coverage gate actually rejects an uncovered branch in a negative control', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'glyph-coverage-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const subject = join(directory, 'subject.mjs');
  const scenario = join(directory, 'scenario.test.mjs');
  await writeFile(
    subject,
    'export function outcome(x) {\n if (x) return true;\n return false;\n}\n',
  );
  await writeFile(
    scenario,
    "import test from 'node:test';\nimport {outcome} from './subject.mjs';\ntest('positive branch only',()=>outcome(true));\n",
  );
  // A fresh CLI must not inherit Node's internal "already a test worker" flag.
  // Otherwise --test silently skips discovery and returns a false green.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(
    process.execPath,
    [
      '--test',
      '--experimental-test-coverage',
      '--test-coverage-branches=100',
      `--test-coverage-include=${subject}`,
      scenario,
    ],
    { encoding: 'utf8', timeout: 10_000, env },
  );
  assert.notEqual(
    result.status,
    0,
    'An uncovered branch must not pass a 100% branch threshold.',
  );
  assert.match(
    result.stdout + result.stderr,
    /coverage.*(threshold|less than)|branch.*coverage/i,
  );
});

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
    timeout: 5000,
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
    timeout: 5000,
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
    `#!/bin/sh\ncase "$*" in check:database|check:docs) exit 0;; check:structure) exit 23;; *) touch "${marker}"; exit 0;; esac\n`,
  );
  await chmod(executable, 0o755);
  const { scripts } = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  const result = spawnSync('sh', ['-c', scripts.check], {
    env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 5000,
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
