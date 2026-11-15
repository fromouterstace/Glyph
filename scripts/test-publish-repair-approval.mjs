import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  digest,
  assertSafePlan,
  assertReview,
} from './lib/database-safety.mjs';

const directory = new URL(
  '../docs/approvals/publish-constraint-repair/',
  import.meta.url,
);

test('the chat-authorized stage-one exception stays digest-bound without fabricating account verification', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('approval.json', directory), 'utf8'),
  );
  assert.ok(manifest.status.startsWith('stage-one-'));
  assert.equal(manifest.target, 'development/public');
  assert.equal(manifest.authorizationRecorded, true);
  assert.equal(
    manifest.authorization.independentlyVerifiedAccountApprovals,
    false,
  );
  assert.equal(manifest.authorization.scope, 'stage-one-development-only');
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
    if (payload.stage === 1) {
      assert.doesNotThrow(() => assertSafePlan(sql, 19));
      assert.throws(() => assertSafePlan(sql, 20));
      assert.throws(() =>
        assertSafePlan(`${sql}\nDROP TABLE glyph_messages;`, 19),
      );
    } else assert.throws(() => assertSafePlan(sql, 19));
  }
});

test('the one-time schema review cannot claim verified identities or widen its target', async () => {
  const review = JSON.parse(
    await readFile(
      new URL('../lib/db/schema-reviews/0019.json', import.meta.url),
      'utf8',
    ),
  );
  assert.doesNotThrow(() => assertReview(review, 18));
  for (const patch of [
    { target: 'production' },
    { independentlyVerifiedAccountApprovals: true },
    { payloadSha256: '0'.repeat(64) },
    { kind: 'generic-unlock' },
  ]) {
    assert.throws(() =>
      assertReview(
        { ...review, authorization: { ...review.authorization, ...patch } },
        18,
      ),
    );
  }
});
