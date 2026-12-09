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
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { runLint, testCase } from './quality-gate-test-helpers.mjs';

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
    const source = [
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      testCase('within the layer budget', maximum - 10),
      testCase('over the layer budget', maximum + 10),
      '',
    ].join('\n');
    const result = runLint(filename, source);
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
