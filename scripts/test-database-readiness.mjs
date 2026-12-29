import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import FakeTimers from '@sinonjs/fake-timers';
import { createReadinessProbe } from '../artifacts/api-server/src/lib/database-readiness.ts';
import {
  databaseCheckContracts,
  databaseIndexContracts,
  databasePrimaryKeyContracts,
  databaseReferenceContracts,
} from '../artifacts/api-server/src/lib/database-integrity-contract.ts';

function assertProbeQuery(text) {
  if (text.includes('LIMIT 0')) {
    for (const column of [
      'glyph_messages',
      'glyph_events',
      'glyph_links',
      'glyph_system_events',
      'glyph_attachments',
      'glyph_message_attachments',
      'glyph_settings',
      'glyph_tracking_budgets',
      'glyph_contacts',
      'contacts.email_suffix',
      'glyph_label_imports',
      'glyph_deliveries',
      'm.body_html',
      'm.attachments',
      'm.archived_at',
      'l.retired_at',
      'a.generation',
      'a.retired_at',
      'ma.attachment_id',
      'ma.position',
      'd.event_id',
      'd.rfc_message_id',
      'o.expires_at',
      'g.generation',
      'sfc.offer_id',
      'sfc.encrypted_payload',
      'dd.event_id',
      'dd.status',
      'dd.attempts',
    ])
      assert.ok(text.includes(column), `missing ${column}`);
    return;
  }
  assertIntegrityQuery(text);
}

test('readiness failure diagnostics are bounded classifications, never connection or catalog details', async () => {
  const diagnostics = [];
  const probe = createReadinessProbe(
    async () => ({
      query: async () => {
        throw new Error('private database value');
      },
      release() {},
    }),
    { onFailure: (detail) => diagnostics.push(detail), now: () => 100 },
  );
  assert.equal(await probe(), false);
  assert.deepEqual(diagnostics, [
    { stage: 'relations', reason: 'database_error', durationMs: 0 },
  ]);
});

test('readiness diagnostic observers cannot mask an integrity failure', async () => {
  const probe = createReadinessProbe(
    async () => ({
      query: async () => ({ rows: [{ name: 'private catalog detail' }] }),
      release() {},
    }),
    {
      onFailure: () => {
        throw new Error('observer failed');
      },
    },
  );
  assert.equal(await probe(), false);
});

test('readiness reports acquisition timeouts once and recovers after the late client is destroyed', async (t) => {
  const clock = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout'] });
  t.after(() => clock.uninstall());
  let releaseConnection;
  let attempts = 0;
  let destroyed = false;
  const diagnostics = [];
  const probe = createReadinessProbe(
    async () => {
      if (++attempts === 1)
        return new Promise((resolve) => {
          releaseConnection = resolve;
        });
      return { query: async () => ({ rows: [] }), release() {} };
    },
    { now: () => clock.now, onFailure: (detail) => diagnostics.push(detail) },
  );
  const first = probe();
  await clock.tickAsync(1001);
  assert.equal(await first, false);
  assert.equal(await probe(), false);
  releaseConnection({
    query: async () => {
      throw new Error('must not query late client');
    },
    release: (destroy) => {
      destroyed = destroy;
    },
  });
  await clock.tickAsync(1001);
  assert.equal(destroyed, true);
  assert.equal(await probe(), true);
  assert.deepEqual(diagnostics, [
    { stage: 'acquire', reason: 'timeout', durationMs: 1000 },
  ]);
});

const requiredIntegrityMarkers = [
  'glyph_messages_pkey',
  'glyph_events_pkey',
  'glyph_links_pkey',
  'glyph_settings_pkey',
  'glyph_system_events_pkey',
  'glyph_attachments_pkey',
  'glyph_anthropic_skill_runs_pkey',
  'glyph_message_attachments_pkey',
  'glyph_gmail_connections_pkey',
  'glyph_gmail_oauth_states_pkey',
  'glyph_deliveries_pkey',
  'glyph_tracking_budgets_message_id_kind_pk',
  'glyph_messages_pixel_token_unique',
  'glyph_events_fingerprint_unique',
  'glyph_links_token_unique',
  'glyph_native_compose_idx',
  'glyph_gmail_connections_email_idx',
  'glyph_delivery_signal_idx',
  'glyph_deliveries_rfc_message_id_unique',
  'glyph_calendar_booking_token_hash_idx',
  'glyph_calendar_booking_owner_time_idx',
  'glyph_calendar_confirmations_offer_fk',
  'glyph_calendar_salesforce_conversions_offer_fk',
  'glyph_calendar_salesforce_conversions_pkey',
  'glyph_calendar_salesforce_conversions_due_idx',
  'glyph_deliveries_message_fk',
  'glyph_deliveries_event_fk',
  'glyph_events_message_fk',
  'glyph_links_message_fk',
  'glyph_message_threads_message_fk',
  'glyph_tracking_budgets_message_fk',
  'glyph_tracking_budgets_kind_check',
  'glyph_tracking_budgets_counts_check',
  'glyph_messages_status_check',
  'glyph_messages_sent_at_check',
  'glyph_deliveries_status_check',
  'glyph_deliveries_sent_gmail_id_check',
  'required_primary_keys',
  'required_indexes',
  'access_method',
  'ref_required.reference_columns',
  'ref_required.match_type',
  'ref_required.is_deferrable',
  'glyph_messages_owner_id_unique',
  'glyph_events_message_id_id_unique',
  'glyph_attachments_owner_id_unique',
  'glyph_anthropic_skill_runs_owner_created_idx',
  'glyph_anthropic_skill_runs_status_check',
  'glyph_anthropic_skill_runs_result_check',
  'glyph_message_attachments_active_position_unique',
  'glyph_message_attachments_position_check',
  'glyph_message_attachments_owner_message_fk',
  'glyph_message_attachments_owner_attachment_fk',
  'glyph_contacts_email_canonical_check',
  'glyph_contacts_email_suffix_check',
  'glyph_calendar_booking_slots_semantics_check',
  'glyph_calendar_days_unique_check',
  'glyph_companies_social_links_semantics_check',
];

function assertIntegrityQuery(text) {
  assert.match(text, /pg_index/);
  assert.match(text, /tbl\.relname = check_required\.table_name/);
  assert.match(text, /pg_get_expr\(c\.conbin, c\.conrelid\)/);
  assert.match(text, /expected_expressions/);
  assert.match(text, /= ANY\(check_required\.expected_expression_md5s\)/);
  assert.match(text, /i\.indisunique = index_required\.is_unique/);
  assert.match(text, /i\.indnkeyatts = cardinality/);
  assert.match(text, /i\.indnatts = i\.indnkeyatts/);
  assert.match(text, /c\.confdeltype = ref_required\.delete_action/);
  assert.match(text, /c\.confupdtype = ref_required\.update_action/);
  for (const constraint of requiredIntegrityMarkers) {
    const reference = databaseReferenceContracts.find(
      (contract) => contract.name === constraint,
    );
    if (reference?.rolloutStatus === 'awaiting-support-key-publication')
      continue;
    assert.ok(text.includes(constraint), `missing ${constraint}`);
  }
  assert.match(text, /required_references/);
  assert.match(text, /ref\.relname = ref_required\.reference_table/);
}

test('semantic check contracts identify source, behavior cases and read-only preflights', async () => {
  const names = new Set();
  for (const contract of databaseCheckContracts) {
    assert.ok(!names.has(contract.name), contract.name);
    names.add(contract.name);
    assert.ok(contract.enforcementOwner, contract.name);
    assert.ok(
      contract.expectedExpressions.length > 0 ||
        (contract.expectedExpressionMd5s?.length > 0 &&
          contract.expectedExpressionMd5s.every((hash) =>
            /^[a-f0-9]{32}$/.test(hash),
          )),
      contract.name,
    );
    assert.ok(contract.positiveCase && contract.negativeCase, contract.name);
    assert.match(
      contract.preflightSql,
      /^SELECT count\(\*\)::bigint AS violations/,
    );
    assert.doesNotMatch(
      contract.preflightSql,
      /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER)\b/i,
    );
    const source = await readFile(
      new URL(`../${contract.source}`, import.meta.url),
      'utf8',
    );
    assert.ok(source.includes(contract.name), contract.name);
  }
  assert.equal(names.size, 74);
});

test('fingerprint alternatives are limited to the reviewed booking round-trip pair', () => {
  assert.deepEqual(
    Object.fromEntries(
      databaseCheckContracts
        .filter((contract) => contract.expectedExpressionMd5s?.length)
        .map((contract) => [contract.name, contract.expectedExpressionMd5s]),
    ),
    {
      glyph_calendar_booking_slots_semantics_check: [
        'e4df14061a3d44a13bab3b12bbba5c2e',
        '6f502affd1a657f7f4e521aac643fd65',
      ],
      glyph_companies_social_links_semantics_check: [
        '798eda41a9683636a7b3f08cc9bdaefb',
      ],
    },
  );
});

test('primary-key and index manifests cover all reviewed application tables', async () => {
  const reviewDir = new URL('../lib/db/schema-reviews/', import.meta.url);
  const files = (await readdir(reviewDir))
    .filter((file) => /^\d{4}\.shape\.json$/.test(file))
    .sort();
  const latest = files.at(-1);
  assert.ok(latest, 'no reviewed database shape is available');
  const shape = JSON.parse(await readFile(new URL(latest, reviewDir), 'utf8'));
  const primaryTables = databasePrimaryKeyContracts.map(
    (contract) => contract.table,
  );
  assert.deepEqual([...primaryTables].sort(), Object.keys(shape).sort());
  assert.equal(new Set(primaryTables).size, primaryTables.length);
  assert.equal(databaseIndexContracts.length, 67);
  assert.deepEqual(
    databaseIndexContracts.find(
      (contract) =>
        contract.name === 'glyph_anthropic_skill_runs_owner_started_idx',
    )?.columns,
    ['owner_id', 'started_at'],
  );
  assert.deepEqual(
    databaseIndexContracts.find(
      (contract) => contract.name === 'glyph_salesforce_crm_company_idx',
    )?.columns,
    ['organization_id', 'available', 'company_key', 'salesforce_id'],
  );
  assert.equal(
    new Set(databaseIndexContracts.map((contract) => contract.name)).size,
    databaseIndexContracts.length,
  );
  for (const contract of databaseIndexContracts) {
    assert.ok(Object.hasOwn(shape[contract.table] ?? {}, contract.columns[0]));
    assert.ok(['btree', 'gin'].includes(contract.accessMethod));
    assert.equal(typeof contract.unique, 'boolean');
    assert.ok(
      contract.predicateExpressions.every(
        (expression) => expression.length > 0,
      ),
    );
  }
});

const reviewedReferenceNames = [
  'glyph_crm_records_owner_id_contact_email_glyph_contacts_owner_id_email_fk',
  'glyph_calendar_confirmations_offer_fk',
  'glyph_calendar_salesforce_conversions_offer_fk',
  'glyph_sequence_attempts_enrollment_fk',
  'glyph_sequence_attempts_message_fk',
  'glyph_sequence_enrollments_contact_fk',
  'glyph_sequence_enrollments_sequence_fk',
  'glyph_sequence_group_members_group_fk',
  'glyph_sequence_group_members_sequence_fk',
  'glyph_deliveries_event_fk',
  'glyph_deliveries_message_fk',
  'glyph_message_attachments_owner_attachment_fk',
  'glyph_message_attachments_owner_message_fk',
  'glyph_deliveries_message_event_fk',
  'glyph_deliveries_owner_message_fk',
  'glyph_events_message_fk',
  'glyph_links_message_fk',
  'glyph_message_threads_message_fk',
  'glyph_tracking_budgets_message_fk',
  'glyph_individual_drafts_batch_fk',
  'glyph_individual_notifications_batch_fk',
  'glyph_slack_deliveries_event_id_glyph_events_id_fk',
  'glyph_discord_deliveries_event_id_glyph_events_id_fk',
  'glyph_event_telemetry_event_id_glyph_events_id_fk',
  'glyph_event_classifications_event_id_glyph_events_id_fk',
  'glyph_salesforce_deliveries_event_id_glyph_events_id_fk',
].sort();

test('reference manifest covers all foreign keys and records their actions', async () => {
  const names = new Set();
  for (const contract of databaseReferenceContracts) {
    assert.ok(!names.has(contract.name), contract.name);
    names.add(contract.name);
    assert.equal(
      contract.enforcementOwner,
      contract.columns.length > 1
        ? 'PostgreSQL composite foreign key'
        : 'PostgreSQL foreign key',
    );
    assert.ok(
      ['awaiting-support-key-publication', 'active'].includes(
        contract.rolloutStatus,
      ),
    );
    assert.ok(contract.columns.length >= 1, contract.name);
    assert.equal(contract.columns.length, contract.referencedColumns.length);
    assert.ok(['cascade', 'no action'].includes(contract.onDelete));
    assert.equal(contract.onUpdate, 'no action');
    assert.equal(contract.matchType, 'simple');
    assert.equal(contract.deferrable, false);
    assert.ok(contract.positiveCase && contract.negativeCase, contract.name);
    assert.match(
      contract.preflightSql,
      /^SELECT count\(\*\)::bigint AS violations/,
    );
    assert.doesNotMatch(
      contract.preflightSql,
      /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER)\b/i,
    );
  }
  assert.deepEqual([...names].sort(), reviewedReferenceNames);
});

test('all foreign-key contracts link to existing enforcement or rollout documentation', async () => {
  for (const contract of databaseReferenceContracts) {
    const source = await readFile(
      new URL(`../${contract.source}`, import.meta.url),
      'utf8',
    );
    assert.ok(source.length > 0, contract.source);
  }
});

test('readiness references every table and column in the reviewed schema inventory', async () => {
  const reviewDir = new URL('../lib/db/schema-reviews/', import.meta.url);
  const files = (await readdir(reviewDir))
    .filter((file) => /^\d{4}\.shape\.json$/.test(file))
    .sort();
  const latest = files.at(-1);
  assert.ok(latest, 'no reviewed database shape is available');
  const shape = JSON.parse(await readFile(new URL(latest, reviewDir), 'utf8'));
  let schemaQuery = '';
  const probe = createReadinessProbe(
    async () => ({
      query: async ({ text }) => {
        if (text.includes('LIMIT 0')) schemaQuery = text;
        return { rows: [] };
      },
      release: () => {},
    }),
    { cacheMs: 0 },
  );

  assert.equal(await probe(), true);
  const aliases = new Map(
    [...schemaQuery.matchAll(/\b(?:FROM|JOIN) (glyph_\w+) (\w+)/g)].map(
      ([, table, alias]) => [table, alias],
    ),
  );
  for (const [table, columns] of Object.entries(shape)) {
    const alias = aliases.get(table);
    assert.ok(alias, `readiness omits ${table}`);
    for (const column of Object.keys(columns))
      assert.match(schemaQuery, new RegExp(`\\b${alias}\\.${column}\\b`));
  }
});

test('database readiness checks critical schema, coalesces callers and briefly caches results', async () => {
  let calls = 0;
  let released = 0;
  let now = 0;
  const probe = createReadinessProbe(
    async () => {
      calls++;
      return {
        query: async ({ text }) => {
          assertProbeQuery(text);
          return { rows: [] };
        },
        release: () => {
          released++;
        },
      };
    },
    { now: () => now },
  );
  assert.deepEqual(await Promise.all([probe(), probe()]), [true, true]);
  assert.equal(await probe(), true);
  assert.equal(calls, 1);
  now = 1_001;
  assert.equal(await probe(), true);
  assert.equal(calls, 2);
  assert.equal(released, 2);
});

test('missing or invalid integrity constraints fail readiness without leaking catalog details', async () => {
  let queries = 0;
  const probe = createReadinessProbe(async () => ({
    query: async ({ text }) => {
      queries++;
      if (text.includes('pg_index'))
        return { rows: [{ name: 'private-index-name' }] };
      return { rows: [] };
    },
    release: () => {},
  }));
  assert.equal(await probe(), false);
  assert.equal(queries, 2);
});

test('unreachable PostgreSQL and missing schema fail readiness without leaking errors', async () => {
  const failedConnect = createReadinessProbe(async () => {
    throw new Error('private connection details');
  });
  assert.equal(await failedConnect(), false);
  let released = false;
  const failedQuery = createReadinessProbe(async () => ({
    query: async () => {
      throw new Error('private schema details');
    },
    release: () => {
      released = true;
    },
  }));
  assert.equal(await failedQuery(), false);
  assert.equal(released, true);
});

test('a late database connection is destroyed after the bounded readiness timeout', async (t) => {
  const clock = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout'] });
  t.after(() => clock.uninstall());
  let resolveConnection;
  let destroyed = false;
  let queried = false;
  const probe = createReadinessProbe(
    () =>
      new Promise((resolve) => {
        resolveConnection = resolve;
      }),
  );
  const result = probe();
  await clock.tickAsync(1_001);
  assert.equal(await result, false);
  resolveConnection({
    query: async () => {
      queried = true;
    },
    release: (destroy) => {
      destroyed = destroy;
    },
  });
  await clock.tickAsync(0);
  assert.equal(destroyed, true);
  assert.equal(queried, false);
});

test('a hanging readiness query times out and does not release a busy client for reuse', async (t) => {
  const clock = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout'] });
  t.after(() => clock.uninstall());
  let finish;
  let destroyed = false;
  const probe = createReadinessProbe(async () => ({
    query: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    release: (destroy) => {
      destroyed = destroy;
    },
  }));
  const result = probe();
  await clock.tickAsync(1_001);
  assert.equal(await result, false);
  finish();
  await clock.tickAsync(0);
  assert.equal(destroyed, true);
});

test('timed-out readiness does not accumulate unresolved pool waiters', async (t) => {
  const clock = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout'] });
  t.after(() => clock.uninstall());
  let attempts = 0;
  const probe = createReadinessProbe(
    () => {
      attempts++;
      return new Promise(() => {});
    },
    { now: () => clock.now },
  );
  const first = probe();
  await clock.tickAsync(1_001);
  assert.equal(await first, false);
  await clock.tickAsync(5_000);
  assert.deepEqual(await Promise.all([probe(), probe(), probe()]), [
    false,
    false,
    false,
  ]);
  assert.equal(attempts, 1);
});
