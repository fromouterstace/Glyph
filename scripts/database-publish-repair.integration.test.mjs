import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  pgTable,
  text,
  uniqueIndex,
  unique,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { isolatedDatabase, messageFixture } from './lib/database-fixture.mjs';

const dbRequire = createRequire(
  new URL('../lib/db/package.json', import.meta.url),
);
const { generateDrizzleJson, generateMigration } = dbRequire('drizzle-kit/api');
const drafts = new URL(
  '../docs/approvals/publish-constraint-repair/',
  import.meta.url,
);
let database, client, schema, originalCheck, originalExpression, message;

before(async () => {
  database = await isolatedDatabase();
  client = await database.connect();
  schema = (await client.query('SELECT current_schema() AS name')).rows[0].name;
  assert.match(schema, /^glyph_test_[a-f0-9]{32}$/);
  await legacyFixture();
  const original = (
    await client.query(`SELECT pg_get_constraintdef(oid) AS value,
    pg_get_expr(conbin,conrelid) AS expression
    FROM pg_constraint WHERE conrelid='glyph_calendar_booking_offers'::regclass
    AND conname='glyph_calendar_booking_slots_semantics_check'`)
  ).rows[0];
  originalCheck = original.value;
  originalExpression = original.expression;
});
after(async () => {
  if (client) {
    await client.query('ROLLBACK');
    client.release();
  }
  await database?.close();
});

async function applyDraft(stage) {
  assert.ok([1, 2].includes(stage));
  const sql = await readFile(
    new URL(`stage-${stage}-development.sql`, drafts),
    'utf8',
  );
  assert.equal(sql.split('SET LOCAL search_path = public;').length, 2);
  await client.query(
    sql.replace(
      'SET LOCAL search_path = public;',
      `SET LOCAL search_path = "${schema}";`,
    ),
  );
}

// Reconstruct the historical pre-repair catalog only
// inside this guarded disposable schema, never in the application's public.
async function legacyFixture() {
  // This later-added relationship did not exist in the historical catalog.
  await client.query(
    'ALTER TABLE glyph_sequence_attempts DROP CONSTRAINT glyph_sequence_attempts_message_fk',
  );
  for (const table of ['glyph_messages', 'glyph_attachments'])
    await client.query(`ALTER TABLE "${table}" DROP CONSTRAINT "${table}_owner_id_unique";
      CREATE UNIQUE INDEX "${table}_owner_id_unique" ON "${table}" (owner_id,id)`);
  const oldReview = await readFile(
    new URL('../lib/db/schema-reviews/0016.sql', import.meta.url),
    'utf8',
  );
  const oldCheck = oldReview
    .split(';')
    .find((sql) =>
      sql.includes('"glyph_calendar_booking_slots_semantics_check"'),
    );
  assert.ok(oldCheck);
  await client.query(`ALTER TABLE glyph_calendar_booking_offers
    DROP CONSTRAINT glyph_calendar_booking_slots_semantics_check; ${oldCheck}`);
  const restore = await readFile(
    new URL('stage-2-development.sql', drafts),
    'utf8',
  );
  for (const statement of restore.split(';'))
    if (statement.trim().startsWith('ALTER TABLE'))
      await client.query(statement.replaceAll('"public".', `"${schema}".`));
}
function model(constraint, child) {
  const parent = pgTable(
    'approval_parent',
    {
      id: text('id').primaryKey(),
      owner: text('owner').notNull(),
    },
    (t) => [
      constraint
        ? unique('approval_owner_key').on(t.owner, t.id)
        : uniqueIndex('approval_owner_key').on(t.owner, t.id),
    ],
  );
  if (!child) return { parent };
  const link = pgTable(
    'approval_link',
    {
      id: text('id').primaryKey(),
      owner: text('owner').notNull(),
      parentId: text('parent_id').notNull(),
    },
    (t) => [
      foreignKey({
        columns: [t.owner, t.parentId],
        foreignColumns: [parent.owner, parent.id],
      }),
    ],
  );
  return { parent, link };
}

test('one-shot key conversion reproduces FK ordering failure on disposable tables', async () => {
  const empty = generateDrizzleJson({});
  const old = generateDrizzleJson(model(false, false));
  const final = generateDrizzleJson(model(true, true));
  const initial = await generateMigration(empty, old);
  const broken = await generateMigration(old, final);
  const local = (sql) => sql.replaceAll('"public".', `"${schema}".`);
  await client.query('BEGIN');
  try {
    for (const sql of initial) await client.query(local(sql));
    await assert.rejects(
      async () => {
        for (const sql of broken) await client.query(local(sql));
      },
      { code: '42830' },
    );
  } finally {
    await client.query('ROLLBACK');
  }
});

test('generated prerequisite and dependent migrations both succeed when applied separately', async () => {
  const empty = generateDrizzleJson({});
  const initial = generateDrizzleJson(model(false, false));
  const prerequisite = generateDrizzleJson(model(true, false));
  const dependent = generateDrizzleJson(model(true, true));
  const baseline = await generateMigration(empty, initial);
  const stageOne = await generateMigration(initial, prerequisite);
  const stageTwo = await generateMigration(prerequisite, dependent);
  assert.doesNotMatch(stageOne.join('\n'), /FOREIGN KEY/);
  assert.doesNotMatch(stageTwo.join('\n'), /DROP INDEX/);
  assert.match(stageTwo.join('\n'), /FOREIGN KEY/);
  await client.query('BEGIN');
  try {
    for (const plan of [baseline, stageOne, stageTwo])
      for (const sql of plan)
        await client.query(sql.replaceAll('"public".', `"${schema}".`));
    assert.equal(
      (
        await client.query(`SELECT count(*)::int AS count FROM pg_constraint
          WHERE conrelid='approval_link'::regclass AND contype='f' AND convalidated`)
      ).rows[0].count,
      1,
    );
  } finally {
    await client.query('ROLLBACK');
  }
});

test('exact staged drafts preserve fixture rows and index identities, then restore owner FKs', async () => {
  message = await messageFixture(client.query.bind(client));
  await client.query(
    `INSERT INTO glyph_attachments
    (id,owner_id,name,size,content_type,object_path,generation)
    VALUES ('repair-attachment',$1,'fixture.txt',3,'text/plain','/fixture/repair','7')`,
    [message.ownerId],
  );
  await client.query(
    `INSERT INTO glyph_message_attachments
    (owner_id,message_id,attachment_id,position) VALUES ($1,$2,'repair-attachment',0)`,
    [message.ownerId, message.id],
  );
  const indexes = await client.query(`SELECT indexrelid::text AS oid
    FROM pg_index WHERE indexrelid IN ('glyph_messages_owner_id_unique'::regclass,
    'glyph_attachments_owner_id_unique'::regclass) ORDER BY indexrelid`);
  await applyDraft(1);
  const keys =
    await client.query(`SELECT conindid::text AS oid FROM pg_constraint
    WHERE conrelid IN ('glyph_messages'::regclass,'glyph_attachments'::regclass)
    AND conname IN ('glyph_messages_owner_id_unique','glyph_attachments_owner_id_unique')
    AND contype='u' AND convalidated ORDER BY conindid`);
  assert.deepEqual(keys.rows, indexes.rows);
  assert.equal(
    (
      await client.query(`SELECT count(*)::int AS count FROM pg_constraint
    WHERE conrelid='glyph_message_attachments'::regclass AND contype='f'`)
    ).rows[0].count,
    0,
  );
  await applyDraft(2);
  const retained =
    await client.query(`SELECT a.generation, a.size FROM glyph_attachments a
    JOIN glyph_message_attachments l ON l.attachment_id=a.id AND l.owner_id=a.owner_id
    JOIN glyph_messages m ON m.id=l.message_id AND m.owner_id=l.owner_id`);
  assert.deepEqual(retained.rows, [{ generation: '7', size: 3 }]);
  await client.query('BEGIN');
  try {
    await assert.rejects(
      client.query(
        `INSERT INTO glyph_message_attachments
      (owner_id,message_id,attachment_id,position) VALUES ('wrong-owner',$1,'repair-attachment',1)`,
        [message.id],
      ),
      { code: '23503' },
    );
  } finally {
    await client.query('ROLLBACK');
  }
});

// Reproduce the wrapper handling observed in the migration introspector.
const introspected = (definition) =>
  definition.replace(/^CHECK\s*\(\(/, '').replace(/\)\)\s*$/, '');

test('CASE CHECK round-trip rejects the old nested wrapper and accepts the drafted predicate', async () => {
  const current = (
    await client.query(`SELECT pg_get_constraintdef(oid) AS value,
    pg_get_expr(conbin,conrelid) AS expression
    FROM pg_constraint WHERE conrelid='glyph_calendar_booking_offers'::regclass
    AND conname='glyph_calendar_booking_slots_semantics_check'`)
  ).rows[0];
  assert.match(introspected(originalCheck), /^CHECK/);
  assert.doesNotMatch(introspected(current.value), /\bCHECK\s*\(/i);
  assert.equal(
    current.expression.replace(/\s/g, ''),
    `(${originalExpression.replace(/\s/g, '')}ISTRUE)`,
  );
  await client.query('BEGIN');
  try {
    await client.query(
      'CREATE TABLE approval_check_copy (LIKE glyph_calendar_booking_offers)',
    );
    await client.query('SAVEPOINT invalid_wrapper');
    await assert.rejects(
      client.query(`ALTER TABLE approval_check_copy
      ADD CONSTRAINT old_roundtrip CHECK (${introspected(originalCheck)})`),
      { code: '42601' },
    );
    await client.query('ROLLBACK TO SAVEPOINT invalid_wrapper');
    await client.query(`ALTER TABLE approval_check_copy
      ADD CONSTRAINT new_roundtrip CHECK (${introspected(current.value)})`);
    for (const [id, duration, expected] of [
      ['valid', 30, true],
      ['invalid', 15, false],
    ]) {
      await client.query('SAVEPOINT booking_case');
      const query = client.query(
        `INSERT INTO approval_check_copy
        (id,owner_id,token_hash,timezone,duration_minutes,offered_slots,state,expires_at,created_at)
        VALUES ($1,'fixture','fixture','America/Los_Angeles',$2,$3::jsonb,'open',now()+interval '1 day',now())`,
        [
          id,
          duration,
          JSON.stringify([
            {
              start: '2030-01-01T18:00:00.000Z',
              end: '2030-01-01T18:30:00.000Z',
            },
          ]),
        ],
      );
      if (expected) await query;
      else
        await assert.rejects(query, {
          code: '23514',
          constraint: 'new_roundtrip',
        });
      await client.query('ROLLBACK TO SAVEPOINT booking_case');
    }
  } finally {
    await client.query('ROLLBACK');
  }
});

test('replaying the non-idempotent draft fails closed and rollback retains restored FKs', async () => {
  await assert.rejects(applyDraft(1));
  await client.query('ROLLBACK');
  const result =
    await client.query(`SELECT count(*)::int AS count FROM pg_constraint
    WHERE conrelid='glyph_message_attachments'::regclass AND contype='f' AND convalidated`);
  assert.equal(result.rows[0].count, 2);
});
