import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import {
  assertSafePlan,
  assertReview,
  assertSchemaInventory,
  assertDevelopmentTarget,
  assertNoSchemaExecution,
  assertImmutable,
  assertExpandOnly,
  assertReviewedShapeTransition,
  assertShape,
} from './lib/database-safety.mjs';

test('additive review SQL is accepted without connecting to a database', () => {
  assert.doesNotThrow(() =>
    assertSafePlan(
      'CREATE TABLE example (id text PRIMARY KEY); CREATE INDEX example_id ON example (id);',
    ),
  );
});

test('destructive and opaque SQL fails closed including mixed case and multi-statements', () => {
  for (const sql of [
    '',
    'DROP TABLE glyph_messages;',
    'tRuNcAtE glyph_events;',
    'ALTER TABLE glyph_messages DROP COLUMN body;',
    'ALTER TABLE glyph_messages RENAME TO messages;',
    'ALTER TABLE glyph_messages ALTER COLUMN body TYPE varchar(10);',
    'DELETE FROM glyph_events;',
    "UPDATE glyph_messages SET body = '';",
    'DO $$ BEGIN END $$;',
    '/* harmless */ DROP TABLE users;',
    'CREATE TABLE x (id text); DROP TABLE glyph_events;',
    'CREATE TABLE x AS SELECT * FROM glyph_messages;',
    'SELECT 1;',
    '\\i other.sql',
    '-- concealed\nCREATE TABLE x (id text);',
  ])
    assert.throws(() => assertSafePlan(sql), undefined, sql);
});

test('safe nullable or constant-default column expansion is accepted without changing existing data', () => {
  for (const sql of [
    'ALTER TABLE glyph_settings ADD COLUMN email_alerts boolean DEFAULT false NOT NULL;',
    'ALTER TABLE "glyph_settings" ADD COLUMN "email_alerts_since" timestamp with time zone;',
    'ALTER TABLE glyph_settings ADD COLUMN alert_mailbox text;',
    'CREATE TABLE alerts (message_id text REFERENCES glyph_messages(id) ON DELETE CASCADE);',
  ])
    assert.doesNotThrow(() => assertSafePlan(sql));
  for (const sql of [
    'ALTER TABLE glyph_settings ADD COLUMN broken text NOT NULL;',
    'ALTER TABLE glyph_settings ADD COLUMN broken text DEFAULT current_user;',
    'ALTER TABLE glyph_settings ADD COLUMN broken boolean DEFAULT true NOT NULL, DROP COLUMN notify_opens;',
    'ALTER TABLE glyph_settings ADD COLUMN broken boolean DEFAULT (some_function());',
    'DROP TABLE glyph_settings CASCADE;',
  ])
    assert.throws(() => assertSafePlan(sql));
});

test('delivery rollout first permits support indexes without admitting unstaged constraints', () => {
  const approved = [
    'CREATE UNIQUE INDEX glyph_messages_owner_id_unique ON glyph_messages (owner_id, id);',
    'CREATE UNIQUE INDEX glyph_events_message_id_id_unique ON glyph_events (message_id, id);',
  ].join('\n');
  assert.doesNotThrow(() => assertSafePlan(approved));
  for (const invalid of [
    'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_owner_message_fk FOREIGN KEY (owner_id, message_id) REFERENCES glyph_messages (owner_id, id) ON DELETE CASCADE;',
    'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_message_event_fk FOREIGN KEY (message_id, event_id) REFERENCES glyph_events (message_id, id) ON DELETE CASCADE;',
    `${approved}\nALTER TABLE glyph_messages DROP COLUMN body;`,
  ])
    assert.throws(() => assertSafePlan(invalid));
});

test('only the reviewed state checks are allowed in schema review version twelve', () => {
  const plan = [
    "ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_status_check CHECK (status IN ('draft','sending','uncertain','sent','failed'));",
    "ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_sent_at_check CHECK (status <> 'sent' OR sent_at IS NOT NULL);",
    "ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_status_check CHECK (status IN ('pending','sending','sent','uncertain','suppressed'));",
    "ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_sent_gmail_id_check CHECK (status <> 'sent' OR gmail_id IS NOT NULL);",
  ].join('\n');
  assert.doesNotThrow(() => assertSafePlan(plan, 12));
  assert.throws(() => assertSafePlan(plan, 11));
  for (const invalid of [
    "ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_status_check CHECK (status IN ('draft','sent'));",
    "ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_sent_at_check CHECK (status <> 'sent' OR sent_at IS NULL);",
    'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_status_check CHECK (status IS NOT NULL);',
    "ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_sent_gmail_id_check CHECK (status <> 'sent' OR gmail_id IS NULL);",
    "ALTER TABLE glyph_events ADD CONSTRAINT glyph_messages_status_check CHECK (status IN ('draft'));",
    `${plan}\nDROP TABLE glyph_messages;`,
  ])
    assert.throws(() => assertSafePlan(invalid, 12));
});

test('only the exact reviewed contact identity checks are allowed in version fifteen', () => {
  const plan = [
    'ALTER TABLE "glyph_contacts" ADD CONSTRAINT "glyph_contacts_email_canonical_check" CHECK (email = lower(btrim(email)) AND length(email) <= 254 AND email ~ \'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$\');',
    'ALTER TABLE "glyph_contacts" ADD CONSTRAINT "glyph_contacts_email_suffix_check" CHECK (email_suffix = lower(btrim(email_suffix)) AND length(email_suffix) <= 253 AND email_suffix = split_part(email, \'@\', 2));',
  ].join('\n');
  assert.doesNotThrow(() => assertSafePlan(plan, 15));
  assert.throws(() => assertSafePlan(plan, 14));
  assert.throws(() => assertSafePlan(plan, 16));
  for (const invalid of [
    'ALTER TABLE glyph_contacts ADD CONSTRAINT glyph_contacts_email_canonical_check CHECK (email IS NOT NULL);',
    'ALTER TABLE glyph_contacts ADD CONSTRAINT glyph_contacts_email_suffix_check CHECK (email_suffix = email);',
    'ALTER TABLE glyph_contacts ADD CONSTRAINT other_table_email_check CHECK (email IS NOT NULL);',
    `${plan}\nALTER TABLE glyph_contacts DROP CONSTRAINT glyph_contacts_owner_email_idx;`,
  ])
    assert.throws(() => assertSafePlan(invalid, 15));
});

test('only the exact calendar integrity plan is allowed in version sixteen', async () => {
  const plan = await readFile(
    new URL('../lib/db/schema-reviews/0016.sql', import.meta.url),
    'utf8',
  );
  assert.doesNotThrow(() => assertSafePlan(plan, 16));
  assert.throws(() => assertSafePlan(`${plan}\nSELECT 1;`, 16));
  assert.throws(() => assertSafePlan(plan, 15));
  assert.throws(() => assertSafePlan(plan.replace('<= 1', '<= 2'), 16));
});

test('only the exact company social-link constraint is allowed in version seventeen', async () => {
  const plan = await readFile(
    new URL('../lib/db/schema-reviews/0017.sql', import.meta.url),
    'utf8',
  );
  assert.doesNotThrow(() => assertSafePlan(plan, 17));
  assert.throws(() => assertSafePlan(`${plan}\nSELECT 1;`, 17));
  assert.throws(() => assertSafePlan(plan, 16));
  assert.throws(() => assertSafePlan(plan.replace('linkedin', 'attacker'), 17));
});

test('library schema expansion admits only the exact reviewed additive plan', async () => {
  const plan = await readFile(
    new URL('../lib/db/schema-reviews/0018.sql', import.meta.url),
    'utf8',
  );
  assert.doesNotThrow(() => assertSafePlan(plan, 18));
  assert.throws(() =>
    assertSafePlan(`${plan}\nDROP TABLE glyph_attachments;`, 18),
  );
  assert.throws(() => assertSafePlan(plan.replace('sales', 'anything'), 18));
  assert.throws(() => assertSafePlan(plan, 17));
});

test('library cohort expansion admits only its exact pinned column and CHECK plan', async () => {
  const plan = await readFile(
    new URL('../lib/db/schema-reviews/0020.sql', import.meta.url),
    'utf8',
  );
  assert.doesNotThrow(() => assertSafePlan(plan, 20));
  for (const invalid of [
    `${plan}\nSELECT 1;`,
    plan.replace('inbound_copy', 'external_value'),
    plan.replace(
      'ADD COLUMN "library_cohort"',
      'DROP COLUMN "library_cohort"; ALTER TABLE "glyph_attachments" ADD COLUMN "library_cohort"',
    ),
    `${plan}\nALTER TABLE glyph_attachments DROP CONSTRAINT glyph_attachments_library_category_check;`,
  ])
    assert.throws(() => assertSafePlan(invalid, 20));
  assert.throws(() => assertSafePlan(plan, 19));
});

test('company enrichment schema admits only nullable text/jsonb columns and an index', () => {
  const plan = [
    'ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "company_name" text;',
    'ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "social_links" jsonb;',
    'CREATE INDEX "glyph_salesforce_crm_company_idx" ON "glyph_salesforce_crm_records" USING btree ("organization_id", "available", "company_key", "salesforce_id");',
  ].join('\n');
  assert.doesNotThrow(() => assertSafePlan(plan, 28));
  for (const invalid of [
    plan.replace(
      'ADD COLUMN "social_links" jsonb',
      'DROP COLUMN "social_links"',
    ),
    plan.replace(
      'ADD COLUMN "company_name" text',
      "ADD COLUMN 'company_name' text",
    ),
    plan.replace(
      'ADD COLUMN "company_name" text',
      'ADD COLUMN "company_name" text DEFAULT',
    ),
    `${plan}\nDELETE FROM glyph_salesforce_crm_records;`,
  ])
    assert.throws(() => assertSafePlan(invalid, 28));
});

test('schema review sequence and evidence are mandatory; no contract bypass', () => {
  const valid = {
    version: 2,
    phase: 'expand',
    reason: 'Add new structure',
    compatibility: 'Old code continues reading old structure',
    recovery: 'Isolated rehearsal evidence reference',
    schema: { file: 'digest' },
  };
  assert.doesNotThrow(() => assertReview(valid, 1));
  for (const invalid of [
    { version: 3 },
    { phase: 'contract' },
    { phase: 'baseline' },
    { reason: '' },
    { compatibility: '' },
    { recovery: '' },
    { schema: {} },
  ])
    assert.throws(() => assertReview({ ...valid, ...invalid }, 1));
});

test('schema omissions, removals and changed hashes cannot produce a green inventory', () => {
  const current = { a: '1', b: '2' };
  assert.doesNotThrow(() => assertSchemaInventory({ b: '2', a: '1' }, current));
  for (const wrong of [{ a: '1' }, { ...current, c: '3' }, { a: '9', b: '2' }])
    assert.throws(() => assertSchemaInventory(wrong, current));
  assert.doesNotThrow(() =>
    assertImmutable(Buffer.from('old'), Buffer.from('old')),
  );
  assert.throws(() =>
    assertImmutable(Buffer.from('old'), Buffer.from('edited')),
  );
});

test('actual schema shape cannot conceal removed tables, columns or narrowing', () => {
  const before = { messages: { id: 'text!', body: 'text?' } };
  for (const after of [
    {},
    { messages: { id: 'text!' } },
    { messages: { id: 'text!', body: 'varchar(10)?' } },
    { messages: { id: 'text!', body: 'text!' } },
  ])
    assert.throws(() => assertExpandOnly(before, after));
  assert.doesNotThrow(() =>
    assertExpandOnly(before, {
      ...before,
      other: { id: 'text!' },
    }),
  );
  assert.throws(() => assertShape(before, {}));
  assert.doesNotThrow(() =>
    assertShape(before, {
      messages: { body: 'text?', id: 'text!' },
    }),
  );
});

test('development push rejects production, missing target and force flags before spawning', () => {
  assert.doesNotThrow(() =>
    assertDevelopmentTarget({ GLYPH_DATABASE_TARGET: 'development' }, []),
  );
  for (const [env, args] of [
    [{}, []],
    [{ GLYPH_DATABASE_TARGET: 'production' }, []],
    [{ NODE_ENV: 'production', GLYPH_DATABASE_TARGET: 'development' }, []],
    [{ GLYPH_DATABASE_TARGET: 'development' }, ['--force']],
  ])
    assert.throws(() => assertDevelopmentTarget(env, args));
  const result = spawnSync(
    process.execPath,
    ['scripts/database-dev-push.mjs'],
    {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, NODE_ENV: 'production' },
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Production uses Publish only/);
});

test('the unpublished normalization exception cannot permit unrelated or future removals', () => {
  const before = {
    glyph_messages: { id: 'text!', owner_id: 'text!', body: 'text!' },
    glyph_message_threads: { message_id: 'text!', owner_id: 'text!' },
  };
  const after = structuredClone(before);
  delete after.glyph_message_threads.owner_id;
  const review = { version: 6, phase: 'normalize-unpublished' };
  assert.doesNotThrow(() =>
    assertReviewedShapeTransition(before, after, review),
  );
  for (const record of [
    { version: 7, phase: 'normalize-unpublished' },
    { version: 6, phase: 'expand' },
  ])
    assert.throws(() => assertReviewedShapeTransition(before, after, record));
  const destructive = structuredClone(after);
  delete destructive.glyph_messages.body;
  assert.throws(() =>
    assertReviewedShapeTransition(before, destructive, review),
  );
  delete after.glyph_messages.owner_id;
  assert.throws(() => assertReviewedShapeTransition(before, after, review));
  assert.throws(() =>
    assertSafePlan('ALTER TABLE glyph_message_threads DROP COLUMN owner_id;'),
  );
});

test('runtime and deployment DDL and migration commands are blocked', () => {
  for (const source of [
    'drizzle-kit push',
    'drizzle-kit migrate',
    'prisma migrate deploy',
    'prisma db push',
    'pnpm run push-force',
    'db.execute(sql`CREATE TABLE IF NOT EXISTS messages (id text)`)',
    'ALTER TABLE glyph_messages ADD body text',
  ])
    assert.throws(() => assertNoSchemaExecution(source));
  assert.doesNotThrow(() => assertNoSchemaExecution('SELECT 1'));
});

test('database safety gate remains mandatory in quality, build, CI and post-merge', async () => {
  const read = async (path) =>
    readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  const root = JSON.parse(await read('package.json'));
  assert.ok(root.scripts.check.startsWith('pnpm check:database &&'));
  assert.ok(root.scripts.build.startsWith('pnpm check &&'));
  const db = JSON.parse(await read('lib/db/package.json'));
  assert.equal(db.scripts.push, 'node ../../scripts/database-dev-push.mjs');
  assert.equal(db.scripts['push-force'], undefined);
  const merge = await read('scripts/post-merge.sh');
  assert.match(merge, /pnpm check:database/);
  assert.doesNotMatch(merge, /pnpm .* push/);
  const workflow = await read('.github/workflows/quality.yml');
  assert.match(workflow, /GLYPH_SCHEMA_BASE:/);
  assert.match(workflow, /fetch-depth: 0/);
});
