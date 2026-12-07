import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ci = readFileSync(
  new URL('../.github/workflows/quality.yml', import.meta.url),
  'utf8',
);
function assertRuntimeCi(source) {
  assert.match(source, /run: pnpm check:runtime/);
  for (const key of ['CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY'])
    assert.ok(
      source.includes(`\${{ secrets.${key} }}`),
      `Missing CI test credential reference: ${key}`,
    );
}
test('checked-in CI requires runtime HTTP and smoke with explicit Clerk configuration', () => {
  assertRuntimeCi(ci);
  assert.throws(() =>
    assertRuntimeCi(ci.replace('run: pnpm check:runtime', 'run: true')),
  );
  assert.throws(() =>
    assertRuntimeCi(ci.replace('secrets.CLERK_SECRET_KEY', 'secrets.MISSING')),
  );
});
for (const args of [[], ['--http-only']]) {
  test(`runtime ${args.join(' ')} fails explicitly without Clerk keys instead of weakening auth`, () => {
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      GLYPH_DATABASE_TESTS: '1',
      CLERK_PUBLISHABLE_KEY: '',
      CLERK_SECRET_KEY: '',
    };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), 'runtime-check.mjs', ...args],
      {
        cwd: new URL('.', import.meta.url),
        env,
        encoding: 'utf8',
        timeout: 15000,
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Configure valid Clerk test keys/);
    assert.doesNotMatch(result.stdout, /built|gate passed/i);
  });
  test(`runtime ${args.join(' ')} refuses a production parent before building or connecting a fixture`, () => {
    const scripts = JSON.parse(
      readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
    ).scripts;
    assert.match(
      scripts['test:runtime'],
      /^GLYPH_DATABASE_TESTS=1 tsx runtime-check\.mjs$/,
    );
    const source = readFileSync(
      new URL('./runtime-check.mjs', import.meta.url),
      'utf8',
    );
    assert.match(source, /NODE_ENV: 'production'/);
    assert.match(source, /PORT: '3000'/);
    const env = {
      ...process.env,
      NODE_ENV: 'production',
      GLYPH_DATABASE_TESTS: '1',
    };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), 'runtime-check.mjs', ...args],
      {
        cwd: new URL('.', import.meta.url),
        env,
        encoding: 'utf8',
        timeout: 15000,
      },
    );
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /built|gate passed/i);
  });
}

test('default HTTP validation owns its API while live contracts remain explicitly selectable', () => {
  const root = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ).scripts;
  const scripts = JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
  ).scripts;
  assert.equal(
    root['check:http'],
    'pnpm --filter @workspace/scripts test:http-isolated',
  );
  assert.equal(
    scripts['test:http-isolated'],
    'GLYPH_DATABASE_TESTS=1 tsx runtime-check.mjs --http-only',
  );
  assert.equal(
    root['check:http:live'],
    'pnpm --filter @workspace/scripts test:tracking-http',
  );
  assert.equal(
    scripts['test:tracking-http'],
    'node --test test-tracking-http.mjs test-mcp-http.mjs',
  );
});
