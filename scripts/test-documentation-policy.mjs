import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertDocumentationPolicy,
  maintainedDocuments,
} from './lib/documentation-policy.mjs';

function fixture() {
  return {
    root: '/workspace',
    files: new Map([
      ['README.md', '[Index](docs/index.md) `pnpm check` `pnpm install`'],
      ['docs/index.md', '[Readme](../README.md#title)'],
    ]),
    scripts: {
      check: 'pnpm check:docs && pnpm lint',
      'check:docs': 'node scripts/check-documentation.mjs',
    },
    exists: (path) => ['README.md', 'docs/index.md'].includes(path),
    maintained: ['README.md', 'docs/index.md'],
  };
}

function maintainedFixture() {
  const f = fixture();
  f.maintained = maintainedDocuments;
  f.files = new Map(maintainedDocuments.map((path) => [path, '# Contract']));
  f.files.set(
    'docs/index.md',
    maintainedDocuments
      .filter((path) => path !== 'docs/index.md')
      .map((path) => `[Contract](../${path})`)
      .join('\n'),
  );
  f.exists = (path) => maintainedDocuments.includes(path);
  return f;
}

const criticalContracts = [
  'docs/authentication.md',
  'docs/guardrail-register.md',
  'docs/library.md',
  'docs/calendar-availability.md',
  'docs/database-integrity-contract.md',
  'docs/database-integrity-roadmap.md',
  'docs/security-activation.md',
  'docs/sequences.md',
  'docs/crm.md',
  'docs/shared-records.md',
  'docs/slack-alerts.md',
  'docs/discord-alerts.md',
  'docs/salesforce-activity.md',
  'docs/salesforce-crm-sync.md',
  'docs/approvals/sequence-support-keys/README.md',
];

test('recent identity, file and schema safety contracts remain mandatory', () => {
  for (const path of criticalContracts)
    assert.ok(maintainedDocuments.includes(path), `Missing contract ${path}`);
  assert.equal(
    assertDocumentationPolicy(maintainedFixture()).documents,
    maintainedDocuments.length,
  );
});

for (const path of criticalContracts) {
  test(`deleting maintained safety contract ${path} fails the gate`, () => {
    const f = maintainedFixture();
    f.files.delete(path);
    assert.throws(
      () => assertDocumentationPolicy(f),
      /Missing maintained document/,
    );
  });
  test(`unindexing maintained safety contract ${path} fails the gate`, () => {
    const f = maintainedFixture();
    f.files.set(
      'docs/index.md',
      f.files.get('docs/index.md').replace(`[Contract](../${path})`, ''),
    );
    assert.throws(() => assertDocumentationPolicy(f), /index omits/);
  });
}
test('valid local targets, fragments and actual root commands pass offline', () => {
  assert.deepEqual(assertDocumentationPolicy(fixture()), {
    documents: 2,
    links: 2,
    commands: 1,
  });
});
test('missing local targets fail instead of leaving broken operating guidance', () => {
  const f = fixture();
  f.files.set('README.md', '[Missing](docs/missing.md)');
  assert.throws(
    () => assertDocumentationPolicy(f),
    /missing local link target/,
  );
});
test('links outside the workspace are rejected even if the file exists', () => {
  const f = fixture();
  f.files.set('README.md', '[Outside](../outside.md)');
  assert.throws(() => assertDocumentationPolicy(f), /escapes the workspace/);
});
test('external URLs and fenced example links are not fetched or treated as files', () => {
  const f = fixture();
  f.files.set(
    'README.md',
    '[External](https://example.invalid/missing)\n```text\n[Example](missing.md)\n```',
  );
  assert.equal(assertDocumentationPolicy(f).links, 1);
});
test('obsolete root commands fail in inline and shell examples', () => {
  for (const source of [
    '`pnpm check:gone`',
    '```sh\npnpm run check:gone\n```',
  ]) {
    const f = fixture();
    f.files.set('README.md', source);
    assert.throws(() => assertDocumentationPolicy(f), /unknown root command/);
  }
});
test('missing maintained files and index entries fail', () => {
  const f = fixture();
  f.files.set('docs/index.md', '# No index entries');
  assert.throws(() => assertDocumentationPolicy(f), /index omits/);
  f.files.delete('README.md');
  assert.throws(
    () => assertDocumentationPolicy(f),
    /Missing maintained document/,
  );
});
test('removing or replacing the mandatory checker fails the policy', () => {
  for (const patch of [
    { check: 'pnpm lint' },
    { 'check:docs': 'echo passed' },
  ]) {
    const f = fixture();
    Object.assign(f.scripts, patch);
    assert.throws(
      () => assertDocumentationPolicy(f),
      /checker|omits documentation/,
    );
  }
});
