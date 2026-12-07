import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '@workspace/db';
import {
  databaseCheckContracts,
  databaseIndexContracts,
  databasePrimaryKeyContracts,
  databaseReferenceContracts,
} from '../artifacts/api-server/src/lib/database-integrity-contract.ts';
import { createReadinessProbe } from '../artifacts/api-server/src/lib/database-readiness.ts';
import {
  createProductionWorkerLifecycle,
  createWorkerLifecycle,
  productionWorkerNames,
} from '../artifacts/api-server/src/lib/worker-lifecycle.ts';
import { isolatedDatabase, messageFixture } from './lib/database-fixture.mjs';
import { startProcess, waitUntil } from './tests/helpers/process-harness.mjs';

let database;
let schema;
before(async () => {
  database = await isolatedDatabase();
  schema = (await database.query('SELECT current_schema() AS name')).rows[0]
    .name;
});
after(async () => database?.close());

test('every declared catalog object is required and equivalent generated names are accepted', async () => {
  const client = await database.connect();
  const readiness = createReadinessProbe(
    async () => ({
      query: (options) => client.query(options),
      release() {},
    }),
    { cacheMs: 0 },
  );
  await client.query('BEGIN');
  try {
    const { rows } = await client.query(`
      SELECT format('ALTER TABLE %I.%I DROP CONSTRAINT %I CASCADE',
        ns.nspname, tbl.relname, c.conname) AS drop_sql,
        format('ALTER TABLE %I.%I RENAME CONSTRAINT %I TO renamed_catalog_object',
          ns.nspname, tbl.relname, c.conname) AS rename_sql,
        c.contype AS kind
      FROM pg_constraint c
      JOIN pg_class tbl ON tbl.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      WHERE ns.nspname = current_schema() AND tbl.relname LIKE 'glyph_%'
        AND c.contype IN ('p','f','c')
      UNION ALL
      SELECT COALESCE(
        (SELECT format('ALTER TABLE %I.%I DROP CONSTRAINT %I CASCADE',
          ns.nspname, tbl.relname, c.conname)
          FROM pg_constraint c WHERE c.conindid = i.indexrelid AND c.contype = 'u'),
        format('DROP INDEX %I.%I CASCADE', ns.nspname, idx.relname)),
        format('ALTER INDEX %I.%I RENAME TO renamed_catalog_object',
          ns.nspname, idx.relname), 'i'
      FROM pg_index i
      JOIN pg_class idx ON idx.oid = i.indexrelid
      JOIN pg_class tbl ON tbl.oid = i.indrelid
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      WHERE ns.nspname = current_schema() AND tbl.relname LIKE 'glyph_%'
        AND NOT i.indisprimary
    `);
    const expectedCatalogObjects =
      databaseCheckContracts.length +
      databaseIndexContracts.length +
      databasePrimaryKeyContracts.length +
      databaseReferenceContracts.filter(
        (reference) => reference.rolloutStatus === 'active',
      ).length;
    assert.equal(rows.length, expectedCatalogObjects);
    for (const row of rows) {
      await client.query('SAVEPOINT catalog_object');
      await client.query(row.drop_sql);
      assert.equal(await readiness(), false, row.drop_sql);
      await client.query('ROLLBACK TO SAVEPOINT catalog_object');
      if (row.kind !== 'c') {
        await client.query(row.rename_sql);
        assert.equal(await readiness(), true, row.rename_sql);
        await client.query('ROLLBACK TO SAVEPOINT catalog_object');
      }
      await client.query('RELEASE SAVEPOINT catalog_object');
    }
    assert.equal(await readiness(), true);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

test('readiness rejects same-named checks, keys, indexes, and references with altered semantics', async () => {
  const readiness = createReadinessProbe(() => pool.connect(), {
    cacheMs: 0,
  });
  assert.equal(await readiness(), true);

  const rejectAlteredDefinition = async (
    drop,
    weakened,
    restoreDrop,
    restore,
  ) => {
    await database.query(drop);
    try {
      await database.query(weakened);
      assert.equal(await readiness(), false);
    } finally {
      await database.query(restoreDrop);
      await database.query(restore);
    }
    assert.equal(await readiness(), true);
  };

  await rejectAlteredDefinition(
    'ALTER TABLE glyph_messages DROP CONSTRAINT glyph_messages_status_check',
    `ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_status_check
      CHECK (status IS NOT NULL)`,
    'ALTER TABLE glyph_messages DROP CONSTRAINT glyph_messages_status_check',
    `ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_status_check
      CHECK (status IN ('draft', 'sending', 'uncertain', 'sent', 'failed'))`,
  );
  await rejectAlteredDefinition(
    'ALTER TABLE glyph_message_threads DROP CONSTRAINT glyph_message_threads_pkey',
    'ALTER TABLE glyph_message_threads ADD PRIMARY KEY (conversation_id)',
    'ALTER TABLE glyph_message_threads DROP CONSTRAINT glyph_message_threads_pkey',
    'ALTER TABLE glyph_message_threads ADD PRIMARY KEY (message_id)',
  );
  await rejectAlteredDefinition(
    'ALTER TABLE glyph_events DROP CONSTRAINT glyph_events_fingerprint_unique',
    'CREATE UNIQUE INDEX glyph_events_fingerprint_unique ON glyph_events(id)',
    'DROP INDEX glyph_events_fingerprint_unique',
    'ALTER TABLE glyph_events ADD CONSTRAINT glyph_events_fingerprint_unique UNIQUE (fingerprint)',
  );
  await rejectAlteredDefinition(
    'DROP INDEX glyph_message_attachments_active_position_unique',
    `CREATE UNIQUE INDEX glyph_message_attachments_active_position_unique
      ON glyph_message_attachments(owner_id, message_id, "position")
      WHERE retired_at IS NOT NULL`,
    'DROP INDEX glyph_message_attachments_active_position_unique',
    `CREATE UNIQUE INDEX glyph_message_attachments_active_position_unique
      ON glyph_message_attachments(owner_id, message_id, "position")
      WHERE retired_at IS NULL`,
  );
  await rejectAlteredDefinition(
    'ALTER TABLE glyph_links DROP CONSTRAINT glyph_links_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_links ADD CONSTRAINT glyph_links_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_events(id) ON DELETE CASCADE`,
    'ALTER TABLE glyph_links DROP CONSTRAINT glyph_links_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_links ADD CONSTRAINT glyph_links_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE`,
  );
  await rejectAlteredDefinition(
    'ALTER TABLE glyph_events DROP CONSTRAINT glyph_events_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_events ADD CONSTRAINT glyph_events_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id)
      ON DELETE SET NULL ON UPDATE CASCADE`,
    'ALTER TABLE glyph_events DROP CONSTRAINT glyph_events_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_events ADD CONSTRAINT glyph_events_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE`,
  );
  await rejectAlteredDefinition(
    'ALTER TABLE glyph_links DROP CONSTRAINT glyph_links_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_links ADD CONSTRAINT glyph_links_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE NOT VALID`,
    'ALTER TABLE glyph_links DROP CONSTRAINT glyph_links_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_links ADD CONSTRAINT glyph_links_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE`,
  );
  await rejectAlteredDefinition(
    'ALTER TABLE glyph_links DROP CONSTRAINT glyph_links_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_links ADD CONSTRAINT glyph_links_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE
      DEFERRABLE INITIALLY DEFERRED`,
    'ALTER TABLE glyph_links DROP CONSTRAINT glyph_links_message_id_glyph_messages_id_fk',
    `ALTER TABLE glyph_links ADD CONSTRAINT glyph_links_message_id_glyph_messages_id_fk
      FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE`,
  );
});

test('production worker lifecycle starts once and stops every scheduler in order', () => {
  const started = [];
  const stopped = [];
  const overrides = Object.fromEntries(
    productionWorkerNames.map((name) => [
      name,
      () => {
        started.push(name);
        return () => stopped.push(name);
      },
    ]),
  );
  const workers = createProductionWorkerLifecycle(overrides);

  assert.equal(workers.start(), true);
  assert.equal(workers.start(), false);
  assert.deepEqual(started, productionWorkerNames);
  assert.equal(workers.stop(), true);
  assert.equal(workers.stop(), false);
  assert.equal(workers.start(), false);
  assert.deepEqual(stopped, productionWorkerNames);
});

test('worker startup failure stops already-started work and cannot restart it', () => {
  const events = [];
  const workers = createWorkerLifecycle([
    {
      name: 'first',
      start() {
        events.push('start:first');
        return () => events.push('stop:first');
      },
    },
    {
      name: 'second',
      start() {
        events.push('start:second');
        throw new Error('synthetic worker start failure');
      },
    },
    {
      name: 'third',
      start() {
        events.push('start:third');
        return () => events.push('stop:third');
      },
    },
  ]);

  assert.throws(() => workers.start(), /synthetic worker start failure/);
  assert.deepEqual(events, ['start:first', 'start:second', 'stop:first']);
  assert.equal(workers.start(), false);
});

test('SIGINT closes an idle API and its database pool cleanly', async (t) => {
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  assert.equal((await fetch(`${worker.base}/api/readyz`)).status, 200);
  worker.child.kill('SIGINT');
  assert.deepEqual(await worker.exit, [0, null]);
});

test('idle database error events do not crash the API or prevent a fresh readiness check', async (t) => {
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  assert.equal((await worker.command('idle-error')).result, true);
  const response = await fetch(`${worker.base}/api/readyz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ready' });
  assert.equal(worker.child.exitCode, null);
});

test('real API readiness fails on missing schema while liveness remains healthy', async (t) => {
  await database.query('ALTER TABLE glyph_links RENAME TO unavailable_links');
  t.after(() =>
    database.query('ALTER TABLE unavailable_links RENAME TO glyph_links'),
  );
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  const live = await fetch(`${worker.base}/api/healthz`);
  const ready = await fetch(`${worker.base}/api/readyz`);
  assert.equal(live.status, 200);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { status: 'not_ready' });
  assert.equal(ready.headers.get('cache-control'), 'no-store');
});

test('real API readiness fails when a required uniqueness index is missing', async (t) => {
  await database.query(
    'ALTER TABLE glyph_events DROP CONSTRAINT glyph_events_fingerprint_unique',
  );
  t.after(() =>
    database.query(
      'ALTER TABLE glyph_events ADD CONSTRAINT glyph_events_fingerprint_unique UNIQUE (fingerprint)',
    ),
  );
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  assert.equal((await fetch(`${worker.base}/api/healthz`)).status, 200);
  const ready = await fetch(`${worker.base}/api/readyz`);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { status: 'not_ready' });
  assert.equal(ready.headers.get('cache-control'), 'no-store');
});

test('real API readiness fails when a required cascading foreign key is missing', async (t) => {
  await database.query(
    'ALTER TABLE glyph_events DROP CONSTRAINT glyph_events_message_id_glyph_messages_id_fk',
  );
  t.after(() =>
    database.query(
      'ALTER TABLE glyph_events ADD CONSTRAINT glyph_events_message_id_glyph_messages_id_fk FOREIGN KEY (message_id) REFERENCES glyph_messages(id) ON DELETE CASCADE',
    ),
  );
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  assert.equal((await fetch(`${worker.base}/api/healthz`)).status, 200);
  const ready = await fetch(`${worker.base}/api/readyz`);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { status: 'not_ready' });
});

test('real API readiness fails when OAuth single-use state loses its primary key', async (t) => {
  await database.query(
    'ALTER TABLE glyph_gmail_oauth_states DROP CONSTRAINT glyph_gmail_oauth_states_pkey',
  );
  t.after(() =>
    database.query(
      'ALTER TABLE glyph_gmail_oauth_states ADD CONSTRAINT glyph_gmail_oauth_states_pkey PRIMARY KEY (state_hash)',
    ),
  );
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  const ready = await fetch(`${worker.base}/api/readyz`);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), { status: 'not_ready' });
});

test('SIGTERM drains an actual blocked pixel write before closing PostgreSQL and exiting', async (t) => {
  const fixture = await messageFixture(database.query);
  const worker = await startProcess(schema);
  t.after(() => worker.stop());
  assert.deepEqual(worker.workerNames, productionWorkerNames);
  assert.deepEqual((await worker.command('worker-state')).result.started, [
    ...productionWorkerNames,
  ]);
  assert.equal((await worker.command('start-workers')).result, false);
  assert.equal((await fetch(`${worker.base}/api/readyz`)).status, 200);
  const lock = await pool.connect();
  t.after(async () => {
    await lock.query('ROLLBACK');
    lock.release();
  });
  await lock.query('BEGIN');
  await lock.query('LOCK TABLE glyph_events IN ACCESS EXCLUSIVE MODE');
  const request = fetch(`${worker.base}/api/glyph/t/${fixture.token}.gif`, {
    signal: AbortSignal.timeout(10_000),
  });
  await waitUntil(
    async () =>
      (
        await database.query(
          'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type=$2) AS waiting',
          [worker.applicationName, 'Lock'],
        )
      ).rows[0].waiting,
  );
  const draining = worker.message('draining');
  worker.child.kill('SIGTERM');
  const stopping = await draining;
  assert.deepEqual(stopping.workers.stopped, productionWorkerNames);
  assert.equal((await worker.command('start-workers')).result, false);
  const afterStop = await worker.command('worker-state-after-50ms');
  assert.equal(afterStop.result.ticks, stopping.workers.ticks);
  await lock.query('COMMIT');
  const response = await request;
  assert.equal(response.status, 200);
  assert.equal((await response.arrayBuffer()).byteLength, 43);
  assert.deepEqual(await worker.exit, [0, null]);
  const stored = await database.query(
    'SELECT type FROM glyph_events WHERE message_id=$1',
    [fixture.id],
  );
  assert.deepEqual(stored.rows, [{ type: 'open' }]);
});

test('a shutdown deadline exits nonzero rather than hanging on a blocked database write', async (t) => {
  const fixture = await messageFixture(database.query);
  const worker = await startProcess(schema, 250);
  t.after(() => worker.stop());
  const lock = await pool.connect();
  t.after(async () => {
    await lock.query('ROLLBACK');
    lock.release();
  });
  await lock.query('BEGIN');
  await lock.query('LOCK TABLE glyph_events IN ACCESS EXCLUSIVE MODE');
  const request = fetch(`${worker.base}/api/glyph/t/${fixture.token}.gif`, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  await waitUntil(
    async () =>
      (
        await database.query(
          'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type=$2) AS waiting',
          [worker.applicationName, 'Lock'],
        )
      ).rows[0].waiting,
  );
  const started = Date.now();
  worker.child.kill('SIGTERM');
  assert.deepEqual(await worker.exit, [1, null]);
  assert.ok(Date.now() - started < 3_000);
  await lock.query('ROLLBACK');
  await request;
  const stored = await database.query(
    'SELECT type FROM glyph_events WHERE message_id=$1',
    [fixture.id],
  );
  // A closed client socket does not synchronously cancel a statement already
  // waiting inside PostgreSQL. Releasing the lock can race with disconnect
  // detection; a forced process exit is not an atomic rollback guarantee.
  // The deadline contract is bounded nonzero exit, not a fabricated write
  // outcome. Recovery must tolerate either result without creating duplicates.
  assert.ok(stored.rows.length <= 1);
  assert.ok(stored.rows.every((event) => event.type === 'open'));
});

test('a committed sending claim survives SIGKILL and restart confirmation stays idempotent', async (t) => {
  const fixture = await messageFixture(database.query, { status: 'draft' });
  const first = await startProcess(schema);
  t.after(() => first.stop());
  assert.equal((await first.command('claim', fixture.id)).result, true);
  first.child.kill('SIGKILL');
  await first.exit;
  const second = await startProcess(schema);
  t.after(() => second.stop());
  const stored = await database.query(
    'SELECT status FROM glyph_messages WHERE id=$1',
    [fixture.id],
  );
  assert.equal(stored.rows[0].status, 'sending');
  assert.equal((await second.command('confirm', fixture.id)).result, true);
  assert.equal((await second.command('confirm', fixture.id)).result, false);
  const events = await database.query(
    'SELECT type FROM glyph_events WHERE message_id=$1',
    [fixture.id],
  );
  assert.deepEqual(events.rows, [{ type: 'sent' }]);
});
