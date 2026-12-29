import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseChanges } from '../artifacts/api-server/src/lib/database-changes.ts';
import { discordReport } from '../artifacts/api-server/src/lib/discord-report.ts';
import { fileChanges } from './lib/file-changes.mjs';

test('file changes name added, changed and deleted files only', () => {
  assert.deepEqual(fileChanges({ a: '1', b: '1' }, { a: '2', c: '1' }), [
    '[MOD] `a`',
    '[DEL] `b`',
    '[NEW] `c`',
  ]);
});

test('database changes report schema and row counts, ignoring resets', () => {
  const counts = (inserted, updated) => ({ inserted, updated, deleted: 0 });
  assert.deepEqual(
    databaseChanges(
      { columns: { a: 'id text' }, rows: { a: counts(5, 9) } },
      {
        columns: { a: 'id text, n integer', b: 'id text' },
        rows: { a: counts(7, 0) },
      },
    ),
    ['Columns changed: a', 'Table added: b', '`public.a`: 2 inserted'],
  );
});

test('long reports stay within Discord limits', () => {
  const messages = discordReport({
    monitor: 'Monitor',
    channel: 'alerts',
    severity: 'INFO',
    title: 'Title',
    lines: Array(100).fill('x'.repeat(500)),
    fields: [['Changes', '100']],
  });
  assert.equal(messages.length, 5);
  for (const { embeds } of messages)
    assert.ok(embeds[0].description.length < 4096);
  assert.match(messages[4].embeds[0].description, /…and \d+ more/);
});
