import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { digest, assertSafePlan } from './lib/database-safety.mjs';

const directory = new URL(
  '../docs/approvals/publish-constraint-repair/',
  import.meta.url,
);

test('repair drafts stay digest-bound, unauthorized and outside the approved schema gate', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('approval.json', directory), 'utf8'),
  );
  assert.equal(manifest.status, 'draft-awaiting-two-person-approval');
  assert.equal(manifest.target, 'development/public');
  assert.equal(manifest.authorizationRecorded, false);
  assert.equal(manifest.appliedToDevelopment, false);
  assert.equal(manifest.appliedToProduction, false);
  assert.deepEqual(
    manifest.payloads.map((p) => p.stage),
    [1, 2],
  );
  for (const payload of manifest.payloads) {
    assert.equal(payload.path, `stage-${payload.stage}-development.sql`);
    const sql = await readFile(new URL(payload.path, directory), 'utf8');
    assert.equal(digest(sql), payload.sha256);
    assert.match(sql, /SET LOCAL search_path = public;/);
    assert.match(sql, /SET LOCAL lock_timeout = '5s';/);
    assert.doesNotMatch(
      sql.replace(/\bON (?:DELETE|UPDATE) NO ACTION\b/g, ''),
      /\b(?:DELETE|TRUNCATE|CASCADE|UPDATE\s+\w+\s+SET)\b/i,
    );
    assert.doesNotMatch(sql, /\bDROP\s+(?:TABLE|COLUMN|INDEX|SCHEMA)\b/i);
    assert.throws(() => assertSafePlan(sql));
    assert.throws(() => assertSafePlan(sql.replace(/^--.*$/gm, '')));
  }
});
