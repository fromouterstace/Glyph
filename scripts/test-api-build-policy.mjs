import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  apiExternalPackages,
  apiModuleReplacements,
  assertApiSourceMapPolicy,
} from '../artifacts/api-server/build-policy.mjs';

test('API bundles externalize only documented runtime boundaries', () => {
  assert.deepEqual(apiExternalPackages, [
    '*.node',
    'pg-native',
    '@google-cloud/storage',
    '@anthropic-ai/sdk',
    '@coroboros/location-timezone',
    '@coroboros/location-timezone/*',
  ]);
});

test('omitted modules stay unreachable from the request parsers', async () => {
  const app = await readFile(
    new URL('../artifacts/api-server/src/app.ts', import.meta.url),
    'utf8',
  );
  // These parsers accept any charset and would need the omitted byte tables.
  assert.doesNotMatch(app, /express\.(?:text|raw)\(/);
  for (const { filter } of apiModuleReplacements)
    assert.ok(filter instanceof RegExp);
});

test('release runs quality checks before production-only artifact builds', () => {
  const replitConfig = readFileSync(
    fileURLToPath(new URL('../.replit', import.meta.url)),
    'utf8',
  );
  const project = replitConfig
    .split('[[workflows.workflow]]')
    .find((section) => section.includes('name = "Project"'));
  assert.ok(project, 'The Project run workflow must exist.');
  const projectTasks = [
    ...project.matchAll(/task = "workflow\.run"\s*\nargs = "([^"]+)"/g),
  ].map(([, name]) => name);
  assert.deepEqual(
    projectTasks,
    // Change monitors are long-running notifiers, not a validation suite.
    ['release', 'monitors'],
    'Project must run one complete release chain instead of launching duplicate validation suites in parallel.',
  );

  const release = replitConfig
    .split('[[workflows.workflow]]')
    .find((section) => section.includes('name = "release"'));
  assert.ok(release, 'The release validation workflow must exist.');
  const command = release.match(/args = "([^"]+)"/)?.[1];
  assert.match(
    command ?? '',
    /^pnpm check:all && NODE_ENV=production PORT=3000 BASE_PATH=\/ pnpm -r --if-present run build:artifact$/,
  );
  const packageJson = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.equal(
    packageJson.scripts.build,
    'pnpm check && NODE_ENV=production pnpm -r --if-present run build:artifact',
    'CI and local builds must run the same production artifact policy.',
  );
});

test('production source maps retain mappings but never embed source text', () => {
  assert.deepEqual(
    assertApiSourceMapPolicy(
      { sources: ['src/index.ts'], mappings: 'AAAA' },
      'production',
    ),
    { sourceCount: 1, embedsSourceText: false },
  );
  assert.throws(
    () =>
      assertApiSourceMapPolicy(
        {
          sources: ['src/index.ts'],
          mappings: 'AAAA',
          sourcesContent: ['secret source'],
        },
        'production',
      ),
    /must omit sourcesContent/,
  );
  assert.throws(
    () =>
      assertApiSourceMapPolicy(
        { sources: ['src/index.ts'], mappings: 'AAAA', sourcesContent: [null] },
        'production',
      ),
    /must omit sourcesContent/,
  );
});

test('development source maps retain source text for mapped stack traces', () => {
  assert.deepEqual(
    assertApiSourceMapPolicy(
      {
        sources: ['src/index.ts'],
        mappings: 'AAAA',
        sourcesContent: ['source'],
      },
      'development',
    ),
    { sourceCount: 1, embedsSourceText: true },
  );
  assert.throws(
    () =>
      assertApiSourceMapPolicy(
        { sources: [], mappings: 'AAAA' },
        'development',
      ),
    /must include source mappings/,
  );
  assert.throws(
    () =>
      assertApiSourceMapPolicy(
        { sources: ['src/index.ts'], mappings: 'AAAA' },
        'development',
      ),
    /must retain source text/,
  );
});
