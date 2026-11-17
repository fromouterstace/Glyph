import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { sql as drizzleSql } from 'drizzle-orm';
import { db } from '@workspace/db';
import { createOwnerTransactionRunner } from '../artifacts/api-server/src/lib/owner-database.ts';
import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { Writable } from 'node:stream';
import {
  serializeRequestLog,
  serializeResponseLog,
} from '../artifacts/api-server/src/lib/request-log.ts';
import {
  isolatedDatabase,
  messageFixture,
  fixtureId,
} from './lib/database-fixture.mjs';
import {
  consumeTrackingBudget,
  TRACKING_BUDGETS,
} from '../artifacts/api-server/src/lib/tracking-budget.ts';
import { createReadinessProbe } from '../artifacts/api-server/src/lib/database-readiness.ts';
import {
  inspectDatabaseAccess,
  inspectDatabaseRowSecurity,
} from '../artifacts/api-server/src/lib/database-access.ts';
import { withRestrictedWriter } from './lib/restricted-database-fixture.mjs';

let database, server, base;
const logs = [];
let nextRequestId = 0;
const sql = (...args) => database.query(...args);
const count = async (message) =>
  (
    await sql(
      'SELECT count(*)::int AS total FROM glyph_events WHERE message_id=$1',
      [message.id],
    )
  ).rows[0].total;
const pixel = (message, options = {}) =>
  fetch(`${base}/api/glyph/t/${message.token}.gif`, {
    ...options,
    headers: {
      'x-request-id': `glyph-integration-${message.id}`,
      ...options.headers,
    },
  });
const isDatabaseReady = () =>
  createReadinessProbe(() => database.connect(), { cacheMs: 0 })();

before(async () => {
  database = await isolatedDatabase();
  const { default: tracking } =
    await import('../artifacts/api-server/src/routes/glyph-tracking.ts');
  const app = express();
  const stream = new Writable({
    write(chunk, _encoding, done) {
      logs.push(JSON.parse(chunk.toString()));
      done();
    },
  });
  const logger = pino(
    {
      level: 'info',
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        "res.headers['set-cookie']",
      ],
    },
    stream,
  );
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) =>
        String(
          req.headers['x-request-id'] ?? `glyph-integration-${++nextRequestId}`,
        ),
      serializers: {
        req: serializeRequestLog,
        res: serializeResponseLog,
      },
    }),
  );
  app.use('/api', tracking);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server)
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  if (database) await database.close();
});

test('database-access preflight rejects the privileged fixture owner', async () => {
  const { rows } = await sql('SELECT current_schema() AS schema');
  const result = await inspectDatabaseAccess(database, rows[0].schema);
  assert.equal(result.safe, false);
  const catalog = await sql(`SELECT count(*)::int AS total FROM pg_tables
    WHERE schemaname=current_schema()`);
  assert.equal(result.tableCount, catalog.rows[0].total);
  assert.ok(result.issues.includes('table_owner'));
  assert.ok(result.issues.includes('can_delete'));
  assert.ok(result.issues.includes('can_truncate'));
});

test('RLS preflight rejects application-shaped tables with no policies', async () => {
  const { rows } = await sql('SELECT current_schema() AS schema');
  const result = await inspectDatabaseRowSecurity(database, rows[0].schema);
  assert.equal(result.configured, false);
  assert.ok(result.tableCount >= 17);
  assert.ok(result.issues.includes('rls_enabled_incomplete'));
  assert.ok(result.issues.includes('rls_forced_incomplete'));
});

test('the application owner-context runner scopes RLS and rolls back failures without retaining context', async () => {
  const rollback = new Error('owner_scope_fixture_rollback');
  const role = `glyph_owner_${randomUUID().replaceAll('-', '')}`;
  await assert.rejects(
    db.transaction(async (transaction) => {
      const catalog = await transaction.execute(
        drizzleSql`SELECT current_schema() AS schema`,
      );
      const schema = catalog.rows[0].schema;
      assert.match(schema, /^glyph_test_[a-f0-9]{32}$/);
      await transaction.execute(drizzleSql`CREATE ROLE ${drizzleSql.identifier(role)}
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`);
      await transaction.execute(drizzleSql`GRANT USAGE ON SCHEMA
      ${drizzleSql.identifier(schema)} TO ${drizzleSql.identifier(role)}`);
      await transaction.execute(drizzleSql`GRANT SELECT,INSERT,UPDATE ON glyph_contacts
      TO ${drizzleSql.identifier(role)}`);
      await transaction.execute(drizzleSql`INSERT INTO glyph_contacts
      (id,owner_id,first_name,last_name,email,email_suffix) VALUES
      ('context-a','scope-a','Before','','a@scope.invalid','scope.invalid'),
      ('context-b','scope-b','Before','','b@scope.invalid','scope.invalid')`);
      await transaction.execute(
        drizzleSql`ALTER TABLE glyph_contacts ENABLE ROW LEVEL SECURITY`,
      );
      await transaction.execute(
        drizzleSql`ALTER TABLE glyph_contacts FORCE ROW LEVEL SECURITY`,
      );
      await transaction.execute(drizzleSql`CREATE POLICY fixture_context_owner ON glyph_contacts
      USING(owner_id=nullif(current_setting('glyph.owner_id',true),''))
      WITH CHECK(owner_id=nullif(current_setting('glyph.owner_id',true),''))`);
      await transaction.execute(
        drizzleSql`SET LOCAL ROLE ${drizzleSql.identifier(role)}`,
      );
      const run = createOwnerTransactionRunner(transaction);
      await run('scope-a', async (owned) => {
        assert.deepEqual(
          (await owned.execute(drizzleSql`SELECT id FROM glyph_contacts`)).rows,
          [{ id: 'context-a' }],
        );
        assert.equal(
          (
            await owned.execute(drizzleSql`UPDATE glyph_contacts
        SET first_name='Unsafe' WHERE id='context-b'`)
          ).rowCount,
          0,
        );
        await assert.rejects(
          run('scope-b', async () => {}),
          /cannot switch owners/,
        );
      });
      assert.deepEqual(
        (await transaction.execute(drizzleSql`SELECT id FROM glyph_contacts`))
          .rows,
        [],
      );
      await assert.rejects(
        run('scope-a', async (owned) => {
          await owned.execute(
            drizzleSql`UPDATE glyph_contacts SET first_name='Failed' WHERE id='context-a'`,
          );
          throw new Error('deliberate_work_failure');
        }),
        /deliberate_work_failure/,
      );
      await run('scope-a', async (owned) => {
        assert.deepEqual(
          (
            await owned.execute(
              drizzleSql`SELECT first_name FROM glyph_contacts`,
            )
          ).rows,
          [{ first_name: 'Before' }],
        );
      });
      await run('scope-b', async (owned) => {
        assert.deepEqual(
          (await owned.execute(drizzleSql`SELECT id FROM glyph_contacts`)).rows,
          [{ id: 'context-b' }],
        );
      });
      assert.deepEqual(
        (await transaction.execute(drizzleSql`SELECT id FROM glyph_contacts`))
          .rows,
        [],
      );
      throw rollback;
    }),
    (error) => error === rollback,
  );
});

test('a real RLS fixture denies cross-owner reads, inserts and updates without leaking context', async () => {
  await withRestrictedWriter(
    database,
    async (client) => {
      assert.equal(
        (await client.query('SELECT id FROM glyph_contacts')).rowCount,
        0,
      );
      await client.query("SELECT set_config('glyph.owner_id',$1,true)", [
        'fixture-a',
      ]);
      assert.deepEqual(
        (await client.query('SELECT id FROM glyph_contacts')).rows,
        [{ id: 'rls-a' }],
      );
      assert.equal(
        (
          await client.query(
            "UPDATE glyph_contacts SET first_name='Unsafe' WHERE id='rls-b'",
          )
        ).rowCount,
        0,
      );
      await client.query('SAVEPOINT deny_foreign_write');
      await assert.rejects(
        client.query(
          `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
       VALUES('rls-foreign','fixture-b','','','foreign@example.invalid','example.invalid')`,
        ),
        { code: '42501' },
      );
      await client.query('ROLLBACK TO SAVEPOINT deny_foreign_write');
      await client.query(
        "UPDATE glyph_contacts SET first_name='Allowed' WHERE id='rls-a'",
      );
      await client.query("SELECT set_config('glyph.owner_id',$1,true)", [
        'fixture-b',
      ]);
      assert.deepEqual(
        (await client.query('SELECT id FROM glyph_contacts')).rows,
        [{ id: 'rls-b' }],
      );
    },
    async (client) => {
      await client.query(
        `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
       VALUES('rls-a','fixture-a','','','a@example.invalid','example.invalid'),
             ('rls-b','fixture-b','','','b@example.invalid','example.invalid')`,
      );
      await client.query(
        'ALTER TABLE glyph_contacts ENABLE ROW LEVEL SECURITY',
      );
      await client.query('ALTER TABLE glyph_contacts FORCE ROW LEVEL SECURITY');
      await client.query(`CREATE POLICY fixture_owner ON glyph_contacts
      USING(owner_id=nullif(current_setting('glyph.owner_id',true),''))
      WITH CHECK(owner_id=nullif(current_setting('glyph.owner_id',true),''))`);
    },
  );
});

test('a restricted PostgreSQL writer can update but cannot delete, truncate or drop', async () => {
  await withRestrictedWriter(database, async (client, schema) => {
    assert.equal((await inspectDatabaseAccess(client, schema)).safe, true);
    await client.query(
      `INSERT INTO glyph_contacts
       (id,owner_id,first_name,last_name,email,email_suffix)
       VALUES ('access-fixture','fixture-owner','Before','','fixture@example.invalid','example.invalid')`,
    );
    await client.query(
      "UPDATE glyph_contacts SET first_name='After' WHERE id='access-fixture'",
    );
    const result = await client.query(
      "SELECT first_name FROM glyph_contacts WHERE id='access-fixture'",
    );
    assert.deepEqual(result.rows, [{ first_name: 'After' }]);
    for (const statement of [
      "DELETE FROM glyph_contacts WHERE id='access-fixture'",
      'TRUNCATE glyph_contacts',
      'DROP TABLE glyph_contacts',
    ]) {
      await client.query('SAVEPOINT denied_operation');
      await assert.rejects(client.query(statement), { code: '42501' });
      await client.query('ROLLBACK TO SAVEPOINT denied_operation');
    }
    const retained = await client.query(
      "SELECT count(*)::int AS total FROM glyph_contacts WHERE id='access-fixture'",
    );
    assert.equal(retained.rows[0].total, 1);
  });
});

test('database readiness covers every current application table and delivery invariant', async () => {
  assert.equal(await isDatabaseReady(), true);
});

const readinessMissingBoundaries = (() => {
  return [
    {
      label: 'delivery table',
      remove:
        'ALTER TABLE glyph_deliveries RENAME TO fixture_missing_deliveries',
      restore:
        'ALTER TABLE fixture_missing_deliveries RENAME TO glyph_deliveries',
    },
    {
      label: 'event relationship',
      remove:
        'ALTER TABLE glyph_deliveries DROP CONSTRAINT glyph_deliveries_event_id_glyph_events_id_fk',
      restore:
        'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_event_id_glyph_events_id_fk FOREIGN KEY (event_id) REFERENCES glyph_events(id) ON DELETE CASCADE',
    },
    {
      label: 'message relationship',
      remove:
        'ALTER TABLE glyph_deliveries DROP CONSTRAINT glyph_deliveries_message_id_glyph_messages_id_fk',
      restore:
        'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_message_id_glyph_messages_id_fk FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE',
    },
    {
      label: 'message ownership support key',
      remove:
        'ALTER TABLE glyph_messages DROP CONSTRAINT glyph_messages_owner_id_unique',
      restore:
        'ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_owner_id_unique UNIQUE(owner_id,id)',
    },
    {
      label: 'event/message support key',
      remove: 'DROP INDEX glyph_events_message_id_id_unique',
      restore:
        'CREATE UNIQUE INDEX glyph_events_message_id_id_unique ON glyph_events(message_id,id)',
    },
    {
      label: 'attachment ownership support key',
      remove:
        'ALTER TABLE glyph_attachments DROP CONSTRAINT glyph_attachments_owner_id_unique',
      restore:
        'ALTER TABLE glyph_attachments ADD CONSTRAINT glyph_attachments_owner_id_unique UNIQUE(owner_id,id)',
    },
    {
      label: 'attachment association active ordering index',
      remove: 'DROP INDEX glyph_message_attachments_active_position_unique',
      restore:
        'CREATE UNIQUE INDEX glyph_message_attachments_active_position_unique ON glyph_message_attachments(owner_id,message_id,position) WHERE retired_at IS NULL',
    },
    {
      label: 'same-named active ordering index with incorrect predicate',
      remove:
        'DROP INDEX glyph_message_attachments_active_position_unique; CREATE UNIQUE INDEX glyph_message_attachments_active_position_unique ON glyph_message_attachments(owner_id,message_id,position) WHERE retired_at IS NOT NULL',
      restore:
        'DROP INDEX glyph_message_attachments_active_position_unique; CREATE UNIQUE INDEX glyph_message_attachments_active_position_unique ON glyph_message_attachments(owner_id,message_id,position) WHERE retired_at IS NULL',
    },
    {
      label: 'same-named attachment ownership key protecting the wrong columns',
      remove:
        'ALTER TABLE glyph_attachments DROP CONSTRAINT glyph_attachments_owner_id_unique; CREATE UNIQUE INDEX glyph_attachments_owner_id_unique ON glyph_attachments(id)',
      restore:
        'DROP INDEX glyph_attachments_owner_id_unique; ALTER TABLE glyph_attachments ADD CONSTRAINT glyph_attachments_owner_id_unique UNIQUE(owner_id,id)',
    },
    {
      label: 'non-unique attachment ownership support index',
      remove:
        'ALTER TABLE glyph_attachments DROP CONSTRAINT glyph_attachments_owner_id_unique; CREATE INDEX glyph_attachments_owner_id_unique ON glyph_attachments(owner_id,id)',
      restore:
        'DROP INDEX glyph_attachments_owner_id_unique; ALTER TABLE glyph_attachments ADD CONSTRAINT glyph_attachments_owner_id_unique UNIQUE(owner_id,id)',
    },
    {
      label: 'same-named ownership support index protecting the wrong columns',
      remove:
        'ALTER TABLE glyph_messages DROP CONSTRAINT glyph_messages_owner_id_unique; CREATE UNIQUE INDEX glyph_messages_owner_id_unique ON glyph_messages(id)',
      restore:
        'DROP INDEX glyph_messages_owner_id_unique; ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_owner_id_unique UNIQUE(owner_id,id)',
    },
    {
      label:
        'standalone owner index cannot replace the explicit UNIQUE constraint',
      remove:
        'ALTER TABLE glyph_attachments DROP CONSTRAINT glyph_attachments_owner_id_unique; CREATE UNIQUE INDEX glyph_attachments_owner_id_unique ON glyph_attachments(owner_id,id)',
      restore:
        'DROP INDEX glyph_attachments_owner_id_unique; ALTER TABLE glyph_attachments ADD CONSTRAINT glyph_attachments_owner_id_unique UNIQUE(owner_id,id)',
    },
    {
      label: 'non-unique event support index',
      remove:
        'DROP INDEX glyph_events_message_id_id_unique; CREATE INDEX glyph_events_message_id_id_unique ON glyph_events(message_id,id)',
      restore:
        'DROP INDEX glyph_events_message_id_id_unique; CREATE UNIQUE INDEX glyph_events_message_id_id_unique ON glyph_events(message_id,id)',
    },
    {
      label: 'delivery idempotency',
      remove:
        'ALTER TABLE glyph_deliveries DROP CONSTRAINT glyph_deliveries_rfc_message_id_unique',
      restore:
        'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_rfc_message_id_unique UNIQUE (rfc_message_id)',
    },
    {
      label: 'delivery primary key',
      remove:
        'ALTER TABLE glyph_deliveries DROP CONSTRAINT glyph_deliveries_pkey',
      restore:
        'ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_pkey PRIMARY KEY (id)',
    },
    {
      label: 'delivery signal uniqueness',
      remove: 'DROP INDEX glyph_delivery_signal_idx',
      restore:
        'CREATE UNIQUE INDEX glyph_delivery_signal_idx ON glyph_deliveries (message_id, type)',
    },
    {
      label: 'same-named index protecting the wrong columns',
      remove:
        'DROP INDEX glyph_delivery_signal_idx; CREATE UNIQUE INDEX glyph_delivery_signal_idx ON glyph_deliveries (id)',
      restore:
        'DROP INDEX glyph_delivery_signal_idx; CREATE UNIQUE INDEX glyph_delivery_signal_idx ON glyph_deliveries (message_id, type)',
    },
    {
      label: 'same-named foreign key targeting the wrong parent',
      remove:
        'ALTER TABLE glyph_deliveries DROP CONSTRAINT glyph_deliveries_event_id_glyph_events_id_fk; ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_event_id_glyph_events_id_fk FOREIGN KEY (event_id) REFERENCES glyph_messages(id) ON DELETE CASCADE',
      restore:
        'ALTER TABLE glyph_deliveries DROP CONSTRAINT glyph_deliveries_event_id_glyph_events_id_fk; ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_event_id_glyph_events_id_fk FOREIGN KEY (event_id) REFERENCES glyph_events(id) ON DELETE CASCADE',
    },
    {
      label: 'same-named check constraint enforcing a weaker rule',
      remove:
        'ALTER TABLE glyph_tracking_budgets DROP CONSTRAINT glyph_tracking_budgets_counts_check; ALTER TABLE glyph_tracking_budgets ADD CONSTRAINT glyph_tracking_budgets_counts_check CHECK (window_count >= 0 AND day_count >= 1)',
      restore:
        'ALTER TABLE glyph_tracking_budgets DROP CONSTRAINT glyph_tracking_budgets_counts_check; ALTER TABLE glyph_tracking_budgets ADD CONSTRAINT glyph_tracking_budgets_counts_check CHECK (window_count >= 1 AND day_count >= 1)',
    },
  ].map((boundary) =>
    boundary.remove.includes(
      'glyph_messages DROP CONSTRAINT glyph_messages_owner_id_unique',
    )
      ? {
          ...boundary,
          // The disposable negative control must detach/reinstate dependent FKs.
          before: [
            'ALTER TABLE glyph_sequence_attempts DROP CONSTRAINT glyph_sequence_attempts_message_fk',
          ],
          after: [
            'ALTER TABLE glyph_sequence_attempts ADD CONSTRAINT glyph_sequence_attempts_message_fk FOREIGN KEY(owner_id,message_id) REFERENCES glyph_messages(owner_id,id)',
          ],
        }
      : boundary,
  );
})();

test('database readiness fails closed when delivery storage or constraints are missing', async () => {
  for (const boundary of readinessMissingBoundaries) {
    for (const statement of boundary.before ?? []) await sql(statement);
    await sql(boundary.remove);
    try {
      assert.equal(await isDatabaseReady(), false, boundary.label);
    } finally {
      await sql(boundary.restore);
      for (const statement of boundary.after ?? []) await sql(statement);
    }
  }
});

test('database readiness rejects missing or weakened calendar, contact, and message checks', async () => {
  const checks = [
    {
      name: 'glyph_contacts_email_canonical_check',
      table: 'glyph_contacts',
      weak: 'CHECK (length(email) > 0)',
    },
    {
      name: 'glyph_contacts_email_suffix_check',
      table: 'glyph_contacts',
      weak: 'CHECK (email_suffix IS NOT NULL)',
    },
    {
      name: 'glyph_calendar_days_unique_check',
      table: 'glyph_calendar_availability',
      weak: 'CHECK (cardinality(days) between 1 and 7)',
    },
    {
      name: 'glyph_calendar_booking_slots_semantics_check',
      table: 'glyph_calendar_booking_offers',
      weak: "CHECK (jsonb_typeof(offered_slots) = 'array')",
    },
    {
      name: 'glyph_messages_status_check',
      table: 'glyph_messages',
      weak: 'CHECK (status IS NOT NULL)',
    },
    {
      name: 'glyph_messages_sent_at_check',
      table: 'glyph_messages',
      weak: 'CHECK (sent_at IS NULL OR id IS NOT NULL)',
    },
    {
      name: 'glyph_deliveries_status_check',
      table: 'glyph_deliveries',
      weak: 'CHECK (status IS NOT NULL)',
    },
    {
      name: 'glyph_deliveries_sent_gmail_id_check',
      table: 'glyph_deliveries',
      weak: 'CHECK (gmail_id IS NULL OR id IS NOT NULL)',
    },
  ];
  for (const check of checks) {
    const current = await sql(
      'SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname=$1 AND conrelid=to_regclass($2)',
      [check.name, check.table],
    );
    assert.equal(current.rows.length, 1, `${check.name} exists`);
    const definition = current.rows[0].definition;
    const remove = `ALTER TABLE ${check.table} DROP CONSTRAINT ${check.name}`;
    const add = (constraint) =>
      `ALTER TABLE ${check.table} ADD CONSTRAINT ${check.name} ${constraint}`;
    await sql(remove);
    try {
      assert.equal(await isDatabaseReady(), false, `${check.name} missing`);
    } finally {
      await sql(add(definition));
    }
    await sql(remove);
    try {
      await sql(add(check.weak));
      assert.equal(await isDatabaseReady(), false, `${check.name} weakened`);
    } finally {
      await sql(remove);
      await sql(add(definition));
    }
  }
});

test('readiness accepts the published booking round-trip but rejects unvalidated and weaker checks', async () => {
  const name = 'glyph_calendar_booking_slots_semantics_check';
  const { rows } = await sql(
    `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
     WHERE conrelid='glyph_calendar_booking_offers'::regclass AND conname=$1`,
    [name],
  );
  assert.equal(rows.length, 1);
  const original = rows[0].definition;
  // Reproduce the actual Publish introspector's wrapper removal and reparse.
  const published = `CHECK (${original.replace(/^CHECK\s*\(\(/, '').replace(/\)\)\s*$/, '')})`;
  const replace = async (definition) => {
    await sql(
      `ALTER TABLE glyph_calendar_booking_offers DROP CONSTRAINT ${name}`,
    );
    await sql(
      `ALTER TABLE glyph_calendar_booking_offers ADD CONSTRAINT ${name} ${definition}`,
    );
  };
  const slots = JSON.stringify([
    { start: '2030-01-01T18:00:00.000Z', end: '2030-01-01T18:30:00.000Z' },
  ]);
  const insert = (id, duration) =>
    sql(
      `INSERT INTO glyph_calendar_booking_offers
       (id,owner_id,token_hash,timezone,duration_minutes,offered_slots,expires_at)
       VALUES ($1,'roundtrip-fixture',$1,'America/Los_Angeles',$2,$3::jsonb,now()+interval '1 day')`,
      [id, duration, slots],
    );
  const retainedId = fixtureId();
  await insert(retainedId, 30);
  assert.equal(await isDatabaseReady(), true, 'source form is healthy');
  try {
    await replace(published);
    const fingerprint = await sql(
      `SELECT md5(regexp_replace(lower(pg_get_expr(conbin,conrelid)),
       '[[:space:]]','','g')) AS value FROM pg_constraint
       WHERE conrelid='glyph_calendar_booking_offers'::regclass AND conname=$1`,
      [name],
    );
    assert.equal(fingerprint.rows[0].value, '6f502affd1a657f7f4e521aac643fd65');
    assert.equal(await isDatabaseReady(), true, 'published form is healthy');
    await assert.rejects(insert(fixtureId(), 15), {
      code: '23514',
      constraint: name,
    });
    await replace(`${published} NOT VALID`);
    assert.equal(
      await isDatabaseReady(),
      false,
      'unvalidated form is rejected',
    );
    await sql(
      `ALTER TABLE glyph_calendar_booking_offers VALIDATE CONSTRAINT ${name}`,
    );
    assert.equal(await isDatabaseReady(), true, 'validated form recovers');
    await replace("CHECK (jsonb_typeof(offered_slots) = 'array')");
    assert.equal(await isDatabaseReady(), false, 'weakened form is rejected');
  } finally {
    await sql(
      `ALTER TABLE glyph_calendar_booking_offers DROP CONSTRAINT IF EXISTS ${name}`,
    );
    await sql(
      `ALTER TABLE glyph_calendar_booking_offers ADD CONSTRAINT ${name} ${original}`,
    );
  }
  assert.equal(await isDatabaseReady(), true, 'original form recovers');
  const retained = await sql(
    'SELECT duration_minutes,offered_slots FROM glyph_calendar_booking_offers WHERE id=$1',
    [retainedId],
  );
  assert.deepEqual(retained.rows, [
    { duration_minutes: 30, offered_slots: JSON.parse(slots) },
  ]);
});

test('a real pixel GET durably records one PostgreSQL event', async () => {
  const message = await messageFixture(sql);
  const response = await pixel(message);
  assert.equal(response.status, 200);
  assert.equal(await count(message), 1);
});

test('repeated pixel loads are separate events, not deduplicated into one open', async () => {
  const message = await messageFixture(sql);
  await Promise.all([pixel(message), pixel(message)]);
  assert.equal(await count(message), 2);
});

test('a concurrent pixel burst is capped while every request still receives the image', async (t) => {
  // A burst crossing a real fixed-window boundary can legitimately admit more.
  t.mock.method(Date, 'now', () => Date.UTC(2026, 0, 1, 12));
  const message = await messageFixture(sql);
  const requests = Array.from(
    { length: TRACKING_BUDGETS.open.windowLimit + 8 },
    () => pixel(message),
  );
  const responses = await Promise.all(requests);
  assert.ok(responses.every((response) => response.status === 200));
  await Promise.all(responses.map((response) => response.arrayBuffer()));
  assert.equal(await count(message), TRACKING_BUDGETS.open.windowLimit);
  assert.ok(
    logs.some(
      (entry) =>
        entry.msg === 'Tracking pixel request' &&
        entry.messageId === message.id &&
        entry.outcome === 'event_budget_exceeded',
    ),
  );
});

test('a limited click still redirects and does not create an event', async (t) => {
  // The request and the prefilled budget must use the same fixed window.
  t.mock.method(Date, 'now', () => Date.UTC(2026, 0, 1, 12));
  const message = await messageFixture(sql);
  const token = fixtureId().replaceAll('-', '').padStart(48, '0');
  const destination = 'https://example.invalid/rate-limited';
  await sql(
    'INSERT INTO glyph_links(id,message_id,token,url) VALUES ($1,$2,$3,$4)',
    [fixtureId(), message.id, token, destination],
  );
  const now = Date.now();
  for (let i = 0; i < TRACKING_BUDGETS.click.windowLimit; i++)
    assert.equal(await consumeTrackingBudget(message.id, 'click', now), true);
  const response = await fetch(`${base}/api/glyph/l/${token}`, {
    redirect: 'manual',
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), destination);
  assert.equal(await count(message), 0);
});

test('concurrent budget admissions are atomic and recover at fixed-window boundaries', async () => {
  const message = await messageFixture(sql);
  const now = Date.UTC(2026, 0, 1);
  const burst = await Promise.all(
    Array.from({ length: 8 }, () =>
      consumeTrackingBudget(message.id, 'reconcile', now),
    ),
  );
  assert.equal(burst.filter(Boolean).length, 1);
  for (let i = 1; i < TRACKING_BUDGETS.reconcile.dayLimit; i++)
    assert.equal(
      await consumeTrackingBudget(
        message.id,
        'reconcile',
        now + i * TRACKING_BUDGETS.reconcile.windowSeconds * 1000,
      ),
      true,
    );
  const dayCapAt = now + TRACKING_BUDGETS.reconcile.dayLimit * 5000;
  assert.equal(
    await consumeTrackingBudget(message.id, 'reconcile', dayCapAt),
    false,
  );
  assert.equal(
    await consumeTrackingBudget(message.id, 'reconcile', now + 86_400_000),
    true,
  );
});

test('HEAD cannot manufacture a pixel-load event', async () => {
  const message = await messageFixture(sql);
  await pixel(message, { method: 'HEAD' });
  assert.equal(await count(message), 0);
});

test('disabled open tracking cannot record a pixel-load event', async () => {
  const message = await messageFixture(sql, { opens: false });
  await pixel(message);
  assert.equal(await count(message), 0);
});

test('an unconfirmed web draft cannot record an open', async () => {
  const message = await messageFixture(sql, { status: 'draft' });
  await pixel(message);
  assert.equal(await count(message), 0);
});

test('sender Gmail compose fetches do not count unconfirmed native drafts', async () => {
  const message = await messageFixture(sql, {
    status: 'draft',
    source: 'gmail',
  });
  await pixel(message, {
    headers: { referer: 'https://mail.google.com/mail/u/0/' },
  });
  assert.equal(await count(message), 0);
  assert.equal(
    logs.findLast((entry) => entry.msg === 'Tracking pixel request')?.outcome,
    'sender_compose_ignored',
  );
});

test('Google proxy requests persist their honest source classification', async () => {
  const message = await messageFixture(sql);
  await pixel(message, { headers: { 'user-agent': 'GoogleImageProxy' } });
  const { rows } = await sql(
    'SELECT source,automated FROM glyph_events WHERE message_id=$1',
    [message.id],
  );
  assert.deepEqual(rows, [
    { source: 'Google image proxy — open signal only', automated: false },
  ]);
});

test('scanner requests remain labeled automated rather than verified human reads', async () => {
  const message = await messageFixture(sql);
  await pixel(message, { headers: { 'user-agent': 'Proofpoint scanner' } });
  const { rows } = await sql(
    'SELECT automated FROM glyph_events WHERE message_id=$1',
    [message.id],
  );
  assert.deepEqual(rows, [{ automated: true }]);
});

test('recorded pixel loads emit one correlated outcome without recipient or token leakage', async () => {
  const message = await messageFixture(sql);
  await pixel(message);
  const emitted = logs.filter(
    (entry) =>
      entry.msg === 'Tracking pixel request' &&
      entry.req?.id === `glyph-integration-${message.id}`,
  );
  assert.equal(
    emitted.length,
    1,
    'Emit exactly one correlated tracking outcome.',
  );
  assert.equal(emitted[0].outcome, 'recorded');
  assert.doesNotMatch(
    JSON.stringify(emitted),
    new RegExp(`${message.token}|recipient@example`),
  );
});

async function linkFixture(message) {
  const token = fixtureId().replaceAll('-', '').padStart(48, '0');
  await sql(
    'INSERT INTO glyph_links(id,message_id,token,url) VALUES ($1,$2,$3,$4)',
    [fixtureId(), message.id, token, 'https://example.invalid/proposal'],
  );
  return `${base}/api/glyph/l/${token}`;
}

test('click redirects record clicks but never infer a pixel load', async () => {
  const message = await messageFixture(sql);
  const response = await fetch(await linkFixture(message), {
    redirect: 'manual',
  });
  const { rows } = await sql(
    'SELECT type FROM glyph_events WHERE message_id=$1',
    [message.id],
  );
  assert.equal(
    response.headers.get('location'),
    'https://example.invalid/proposal',
  );
  assert.deepEqual(rows, [{ type: 'click' }]);
});

test('disabled click tracking still redirects without recording engagement', async () => {
  const message = await messageFixture(sql, { clicks: false });
  const response = await fetch(await linkFixture(message), {
    redirect: 'manual',
  });
  assert.equal(response.status, 302);
  assert.equal(await count(message), 0);
});

test('deleting a message cascades its links and events without orphan rows', async () => {
  const message = await messageFixture(sql);
  await linkFixture(message);
  await pixel(message);
  await sql('DELETE FROM glyph_messages WHERE id=$1', [message.id]);
  assert.equal(await count(message), 0);
  assert.equal(
    (
      await sql(
        'SELECT count(*)::int AS total FROM glyph_links WHERE message_id=$1',
        [message.id],
      )
    ).rows[0].total,
    0,
  );
});

test('PostgreSQL rejects duplicate pixel tokens', async () => {
  const message = await messageFixture(sql);
  await assert.rejects(messageFixture(sql, { token: message.token }), {
    code: '23505',
  });
});

test('PostgreSQL rejects orphan engagement events', async () => {
  await assert.rejects(
    sql(
      `INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES ($1,$2,'open','fixture',$3)`,
      [fixtureId(), fixtureId(), fixtureId()],
    ),
    { code: '23503' },
  );
});

test('reply fingerprints enforce idempotency at the database boundary', async () => {
  const message = await messageFixture(sql);
  const fingerprint = `reply:${message.id}`;
  const insert = () =>
    sql(
      `INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES ($1,$2,'reply','standard Message-ID headers',$3)`,
      [fixtureId(), message.id, fingerprint],
    );
  await insert();
  await assert.rejects(insert(), { code: '23505' });
  assert.equal(await count(message), 1);
});

test('a native compose key cannot create duplicate drafts for the same owner', async () => {
  const first = await messageFixture(sql);
  const second = await messageFixture(sql);
  await sql(
    "UPDATE glyph_messages SET native_compose_key='one-compose' WHERE id=$1",
    [first.id],
  );
  await assert.rejects(
    sql(
      "UPDATE glyph_messages SET native_compose_key='one-compose' WHERE id=$1",
      [second.id],
    ),
    { code: '23505' },
  );
});

test('reply storage never manufactures a corresponding pixel-load event', async () => {
  const message = await messageFixture(sql);
  await sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES ($1,$2,'reply','standard headers',$3)",
    [fixtureId(), message.id, fixtureId()],
  );
  const { rows } = await sql(
    'SELECT type FROM glyph_events WHERE message_id=$1',
    [message.id],
  );
  assert.deepEqual(rows, [{ type: 'reply' }]);
});

test('database insert failures still return the image but emit a failure signal', async () => {
  const message = await messageFixture(sql);
  await sql(
    'ALTER TABLE glyph_events RENAME TO fixture_temporarily_unavailable',
  );
  let response;
  try {
    response = await pixel(message);
  } finally {
    await sql(
      'ALTER TABLE fixture_temporarily_unavailable RENAME TO glyph_events',
    );
  }
  assert.equal(response.status, 200);
  const failure = logs.findLast(
    (entry) =>
      entry.msg === 'Pixel signal could not be recorded' &&
      entry.req?.id === `glyph-integration-${message.id}`,
  );
  assert.ok(
    failure,
    'The failure log must include its originating request ID.',
  );
  assert.doesNotMatch(JSON.stringify(failure), new RegExp(message.token));
  assert.equal(await count(message), 0);
});
