import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  pgTable,
  text,
  uniqueIndex,
  unique,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { isolatedDatabase } from './lib/database-fixture.mjs';

const drafts = new URL(
  '../docs/approvals/sequence-support-keys/',
  import.meta.url,
);
const dbRequire = createRequire(
  new URL('../lib/db/package.json', import.meta.url),
);
const { generateDrizzleJson, generateMigration } = dbRequire('drizzle-kit/api');
let db, client, schema;
before(async () => {
  db = await isolatedDatabase();
  client = await db.connect();
  schema = (await client.query('SELECT current_schema() AS name')).rows[0].name;
  assert.match(schema, /^glyph_test_[a-f0-9]{32}$/);
});
after(async () => {
  if (client) {
    await client.query('ROLLBACK');
    client.release();
  }
  await db?.close();
});
async function draft(stage) {
  assert.ok([1, 2].includes(stage));
  const sql = await readFile(
    new URL(`stage-${stage}-development.sql`, drafts),
    'utf8',
  );
  assert.equal(sql.split('SET LOCAL search_path = public;').length, 2);
  return sql.replace(
    'SET LOCAL search_path = public;',
    `SET LOCAL search_path = "${schema}";`,
  );
}
async function emailIndex() {
  return (
    await client.query(`SELECT indexrelid::text AS oid,indisunique,indisvalid
    FROM pg_index WHERE indexrelid='glyph_contacts_owner_email_idx'::regclass`)
  ).rows[0];
}
const contact = (id, owner) =>
  client.query(
    "INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,$2,'Test','Contact',$3,'example.invalid')",
    [id, owner, `${id}@example.invalid`],
  );
const enroll = (id, owner, contactId) =>
  client.query(
    `INSERT INTO glyph_sequence_enrollments(id,owner_id,sequence_id,contact_id,contact_email,contact_name,mailbox_email,origin,steps,next_at)
   VALUES($1,$2,'sequence-support-fixture',$3,$4,'Contact','sender@example.invalid','https://example.invalid','[{}]',now())`,
    [
      id,
      owner,
      contactId,
      id === 'sequence-valid'
        ? 'original@example.invalid'
        : `${id}@example.invalid`,
    ],
  );

test('an initially populated enrollment table aborts before changing its email-based FK', async () => {
  await client.query('BEGIN');
  try {
    await contact('nonempty-contact', 'nonempty-owner');
    await client.query(
      "INSERT INTO glyph_sequences(id,owner_id,name,steps) VALUES('nonempty-sequence','nonempty-owner','Existing sequence','[{}]')",
    );
    await client.query(`INSERT INTO glyph_sequence_enrollments
      (id,owner_id,sequence_id,contact_email,contact_name,mailbox_email,origin,steps,next_at)
      VALUES('nonempty-enrollment','nonempty-owner','nonempty-sequence','nonempty-contact@example.invalid',
      'Contact','sender@example.invalid','https://example.invalid','[{}]',now())`);
    // The exact draft begins a transaction too; its guard must fail before any
    // schema change. Roll back the outer fixture transaction, retaining no rows.
    await assert.rejects(client.query(await draft(1)), { code: 'P0001' });
  } finally {
    await client.query('ROLLBACK');
  }
  const state = (
    await client.query(`SELECT
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='glyph_sequence_enrollments'::regclass
      AND attname='contact_id' AND NOT attisdropped) AS new_column,
    (SELECT pg_get_constraintdef(oid) FROM pg_constraint
      WHERE conrelid='glyph_sequence_enrollments'::regclass
      AND conname='glyph_sequence_enrollments_contact_fk') AS original_fk`)
  ).rows[0];
  assert.equal(state.new_column, false);
  assert.match(state.original_fk, /FOREIGN KEY \(owner_id, contact_email\)/);
});

test('exact staged drafts preserve contact rows and email index while restoring contact-ID ownership', async () => {
  await contact('sequence-contact-a', 'sequence-owner');
  await contact('sequence-contact-b', 'different-owner');
  const before = await emailIndex();
  await client.query(await draft(1));
  assert.deepEqual(await emailIndex(), before);
  assert.equal(
    (await client.query('SELECT count(*)::int AS n FROM glyph_contacts'))
      .rows[0].n,
    2,
  );
  await client.query(
    "INSERT INTO glyph_sequences(id,owner_id,name,steps) VALUES('sequence-support-fixture','sequence-owner','Draft test','[{}]')",
  );
  await enroll('sequence-valid', 'sequence-owner', 'sequence-contact-a');
  await client.query(await draft(2));
  assert.deepEqual(await emailIndex(), before);
  for (const contactId of ['sequence-contact-b', 'nonexistent']) {
    await assert.rejects(
      enroll(`invalid-${contactId}`, 'sequence-owner', contactId),
      { code: '23503' },
    );
  }
  const reference = (
    await client.query(`SELECT fk.convalidated,fk.conindid=uk.conindid AS explicit_support
    FROM pg_constraint fk JOIN pg_constraint uk ON uk.conrelid='glyph_contacts'::regclass
    AND uk.conname='glyph_contacts_owner_id_unique' AND uk.contype='u'
    WHERE fk.conrelid='glyph_sequence_enrollments'::regclass
    AND fk.conname='glyph_sequence_enrollments_contact_fk'`)
  ).rows[0];
  assert.deepEqual(reference, { convalidated: true, explicit_support: true });
  await client.query(
    "UPDATE glyph_contacts SET email='changed@example.invalid' WHERE id='sequence-contact-a'",
  );
  const snapshot = (
    await client.query(
      "SELECT contact_id,contact_email FROM glyph_sequence_enrollments WHERE id='sequence-valid'",
    )
  ).rows[0];
  assert.deepEqual(snapshot, {
    contact_id: 'sequence-contact-a',
    contact_email: 'original@example.invalid',
  });
});

test('nonempty/replayed stage one fails closed without removing the restored FK or rows', async () => {
  await assert.rejects(client.query(await draft(1)), { code: 'P0001' });
  await client.query('ROLLBACK');
  assert.equal(
    (
      await client.query(
        "SELECT count(*)::int AS n FROM glyph_sequence_enrollments WHERE id='sequence-valid'",
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(
    enroll('still-protected', 'sequence-owner', 'sequence-contact-b'),
    { code: '23503' },
  );
  await assert.rejects(client.query(await draft(2)), { code: '42710' });
  await client.query('ROLLBACK');
});

function model(stage) {
  const contacts = pgTable(
    'sequence_approval_contacts',
    {
      id: text('id').primaryKey(),
      owner: text('owner_id').notNull(),
      email: text('email').notNull(),
    },
    (t) => [
      uniqueIndex('sequence_approval_email_idx').on(t.owner, t.email),
      ...(stage > 0
        ? [unique('sequence_approval_owner_id_key').on(t.owner, t.id)]
        : []),
    ],
  );
  if (!stage) return { contacts };
  const enrollments = pgTable(
    'sequence_approval_enrollments',
    {
      id: text('id').primaryKey(),
      owner: text('owner_id').notNull(),
      contact: text('contact_id').notNull(),
    },
    (t) =>
      stage === 2
        ? [
            foreignKey({
              columns: [t.owner, t.contact],
              foreignColumns: [contacts.owner, contacts.id],
            }),
          ]
        : [],
  );
  return { contacts, enrollments };
}
test('generated two-stage model migrations retain the email index and publish the key before its FK', async () => {
  const snapshots = [
    generateDrizzleJson({}),
    ...[0, 1, 2].map((n) => generateDrizzleJson(model(n))),
  ];
  const plans = [];
  for (let i = 1; i < snapshots.length; i++)
    plans.push(await generateMigration(snapshots[i - 1], snapshots[i]));
  assert.doesNotMatch(plans[1].join('\n'), /DROP|FOREIGN KEY/);
  assert.match(plans[1].join('\n'), /UNIQUE\("owner_id","id"\)/);
  assert.doesNotMatch(plans[2].join('\n'), /DROP|ADD CONSTRAINT[^;]+UNIQUE/);
  assert.match(plans[2].join('\n'), /FOREIGN KEY/);
  await client.query('BEGIN');
  try {
    for (const plan of plans)
      for (const sql of plan)
        await client.query(sql.replaceAll('"public".', `"${schema}".`));
    const index = await client.query(
      "SELECT indisunique,indisvalid FROM pg_index WHERE indexrelid='sequence_approval_email_idx'::regclass",
    );
    assert.deepEqual(index.rows, [{ indisunique: true, indisvalid: true }]);
  } finally {
    await client.query('ROLLBACK');
  }
});

test('approval manifest pins exact SQL but grants no execution authority', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('approval.json', drafts), 'utf8'),
  );
  assert.equal(manifest.applicationAuthorized, false);
  assert.deepEqual(manifest.verifiedApprovals, []);
  assert.equal(manifest.hostingChangeAuthorized, false);
  for (const [file, digest] of Object.entries(manifest.payloadSha256)) {
    assert.match(file, /^stage-[12]-development\.sql$/);
    const bytes = await readFile(new URL(file, drafts));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  }
  assert.equal(Object.keys(manifest.payloadSha256).length, 2);
});
