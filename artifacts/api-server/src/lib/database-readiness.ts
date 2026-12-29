import {
  databaseCheckContracts,
  databaseIndexContracts,
  databasePrimaryKeyContracts,
  databaseReferenceContracts,
} from './database-integrity-contract';

interface Connection {
  query(options: { text: string; query_timeout: number }): Promise<unknown>;
  release(destroy?: boolean): void;
}

interface ProbeResult {
  rows: unknown[];
}

// Parse critical relations without scanning rows or exposing account data.
const probeSql = `SELECT m.id, m.owner_id, m.recipient_email, m.recipient_name,
  m.to_emails, m.cc_emails, m.bcc_emails, m.subject, m.body, m.body_html,
  m.attachments, m.track_opens, m.track_clicks, m.status, m.pixel_token,
  m.gmail_id, m.rfc_message_id, m.delivery_source, m.native_compose_key,
  m.created_at, m.sent_at, m.archived_at,
  e.id, e.message_id, e.type, e.url, e.automated, e.source, e.read, e.fingerprint, e.occurred_at,
  l.id, l.message_id, l.token, l.url, l.retired_at,
  s.id, s.owner_id, s.event_type, s.session_fingerprint, s.occurred_at,
  g.owner_id, g.id, g.email, g.generation, g.reply_identity, g.encrypted_tokens, g.updated_at,
  o.state_hash, o.owner_id, o.session_hash, o.origin, o.encrypted_verifier, o.claimed_at, o.expires_at,
  a.id, a.owner_id, a.name, a.size, a.content_type, a.object_path, a.generation, a.created_at, a.retired_at, a.library_category, a.library_cohort,
  pref.owner_id, pref.email_alerts, pref.email_alerts_since, pref.alert_mailbox,
  pref.notify_opens, pref.notify_clicks, pref.notify_replies,
  pref.default_track_opens, pref.default_track_clicks, pref.tracking_base_url,
  b.message_id, b.kind, b.window_bucket, b.window_count, b.day_bucket, b.day_count, b.updated_at,
  contacts.id, contacts.owner_id, contacts.first_name, contacts.last_name,
  contacts.email, contacts.email_suffix, contacts.created_at,
  companies.owner_id, companies.domain, companies.name, companies.website, companies.social_links, companies.archived_at,
  threads.message_id, threads.conversation_id,
  threads.reference_ids, threads.sender_email, threads.headers_checked,
  imports.owner_id, imports.mailbox_identity, imports.page_token, imports.status, imports.last_synced_at,
  d.id, d.owner_id, d.message_id, d.event_id, d.type, d.consent_at,
  d.mailbox, d.status, d.rfc_message_id, d.gmail_id, d.created_at, d.updated_at
  , ma.owner_id, ma.message_id, ma.attachment_id, ma.position, ma.created_at, ma.retired_at
  , cal.owner_id, cal.timezone, cal.days, cal.start_time, cal.end_time,
  cal.slot_minutes, cal.updated_at,
  bo.id, bo.owner_id, bo.token_hash, bo.timezone, bo.duration_minutes,
  bo.offered_slots, bo.state, bo.expires_at, bo.booked_start, bo.booked_end,
  bo.guest_email_hash, bo.google_event_id, bo.booked_at, bo.created_at,
  bc.offer_id, bc.status, bc.encrypted_payload, bc.gmail_id, bc.created_at, bc.updated_at,
  sfc.offer_id, sfc.status, sfc.encrypted_payload, sfc.organization_id, sfc.user_id,
  sfc.opportunity_id, sfc.error_code, sfc.next_at, sfc.lease_until, sfc.lease_token,
  sfc.created_at, sfc.updated_at,
  seq.id, seq.owner_id, seq.name, seq.steps, seq.status, seq.created_at,
  en.id, en.owner_id, en.sequence_id, en.contact_email, en.contact_name, en.mailbox_email,
  en.origin, en.steps, en.status, en.next_step, en.next_at, en.claimed_at, en.last_error, en.created_at,
  att.id, att.owner_id, att.enrollment_id, att.step, att.message_id, att.created_at,
  ra.id, ra.owner_id, ra.label, ra.token_hash, ra.created_at, ra.expires_at, ra.revoked_at,
  sc.owner_id, sc.enabled, sc.enabled_since, sc.consent_id, sc.team_id, sc.channel_id, sc.updated_at,
  sd.event_id, sd.consent_id, sd.team_id, sd.channel_id, sd.status, sd.attempts,
  sd.next_at, sd.updated_at, sd.slack_ts, sd.error_code,
  dd.event_id, dd.status, dd.attempts, dd.next_at, dd.updated_at, dd.error_code,
  ns.owner_id, ns.mailbox_identity_hash, ns.query_after, ns.page_token,
  ns.lease_token, ns.lease_until, ns.updated_at,
  sf.owner_id, sf.enabled, sf.enabled_since, sf.consent_id, sf.organization_id, sf.user_id, sf.updated_at,
  sfd.event_id, sfd.consent_id, sfd.organization_id, sfd.user_id, sfd.status, sfd.attempts,
  sfd.targets, sfd.error_code, sfd.next_at, sfd.updated_at,
  crm.owner_id, crm.contact_email, crm.stage, crm.closed_outcome, crm.notes, crm.updated_at,
  sfcrm.organization_id, sfcrm.object_type, sfcrm.salesforce_id, sfcrm.name, sfcrm.email,
  sfcrm.company, sfcrm.title, sfcrm.phone, sfcrm.company_name, sfcrm.website,
  sfcrm.social_links, sfcrm.company_key, sfcrm.company_domain,
  sfcrm.stage, sfcrm.amount, sfcrm.currency, sfcrm.close_date,
  sfcrm.converted, sfcrm.opted_out, sfcrm.modified_at, sfcrm.synced_at, sfcrm.run_id, sfcrm.available,
  sfcrms.object_type, sfcrms.organization_id, sfcrms.user_id, sfcrms.run_id, sfcrms.cursor,
  sfcrms.fields, sfcrms.omitted_fields, sfcrms.seen_cursors, sfcrms.processed, sfcrms.expected,
  sfcrms.last_success_at, sfcrms.next_at, sfcrms.lease_until, sfcrms.lease_token, sfcrms.error_code,
  mc.client_id, mc.client_name, mc.redirect_uris, mc.created_at,
  mcode.code_hash, mcode.consent_id, mcode.client_id, mcode.owner_id, mcode.redirect_uri,
  mcode.code_challenge, mcode.resource, mcode.scopes, mcode.expires_at,
  mcode.used_at, mcode.created_at,
  mt.id, mt.client_id, mt.owner_id, mt.access_token_hash, mt.refresh_token_hash,
  mt.resource, mt.scopes, mt.expires_at, mt.refresh_expires_at, mt.revoked_at,
   mt.created_at, mt.updated_at,
   ib.id, ib.owner_id, ib.external_id, ib.batch_name, ib.organization_id, ib.lead_ids,
   ib.status, ib.created_at, ib.completed_at, ib.archived_at,
   ids.id, ids.owner_id, ids.batch_id, ids.lead_id, ids.email, ids.first_name,
   ids.last_name, ids.company, ids.time_zone, ids.time_zone_source,
   ids.research_summary, ids.research_sources, ids.steps, ids.payload_hash,
   ids.revision, ids.status, ids.sequence_id, ids.enrollment_id, ids.approved_by,
   ids.approved_at, ids.created_at, ids.updated_at, ids.archived_at,
   ino.id, ino.owner_id, ino.batch_id, ino.channel, ino.status,
   ino.provider_id, ino.last_error, ino.updated_at,
   sg.id, sg.owner_id, sg.name, sg.revision, sg.created_at, sg.updated_at,
   sgm.owner_id, sgm.group_id, sgm.sequence_id, sgm.removed_at,
   crs.owner_id, crs.enabled, crs.baseline_complete, crs.cursor, crs.updated_at,
   crj.id, crj.owner_id, crj.company_id, crj.company_name, crj.domain, crj.website,
   crj.status, crj.attempts, crj.claim_id, crj.claim_expires_at, crj.failure_code,
   crj.result, crj.result_hash, crj.completed_at, crj.created_at, crj.updated_at,
  tel.event_id, tel.owner_id, tel.ip_ciphertext, tel.user_agent_ciphertext, tel.ip_hash,
  tel.asn, tel.network_provider, tel.network_type, tel.is_proxy, tel.is_bot,
  tel.is_internal, tel.elapsed_seconds, tel.expires_at, tel.captured_at,
  cls.event_id, cls.version, cls.classification, cls.confidence, cls.reasons,
  cls.duplicate, cls.classified_at,
   asr.id, asr.owner_id, asr.plugin, asr.skill_id, asr.skill_name, asr.status,
   asr.result, asr.failure_code, asr.source_commit, asr.source_files,
    asr.created_at, asr.started_at, asr.updated_at,
  prv.owner_id, prv.capture_network, prv.retention_days, prv.internal_networks,
  prv.internal_emails, prv.updated_at,
  opt.owner_id, opt.email, opt.active, opt.updated_at,
  tal.id, tal.owner_id, tal.action, tal.subject, tal.created_at
  FROM glyph_messages m LEFT JOIN glyph_events e ON false
  LEFT JOIN glyph_links l ON false LEFT JOIN glyph_system_events s ON false
  LEFT JOIN glyph_gmail_connections g ON false
  LEFT JOIN glyph_gmail_oauth_states o ON false
  LEFT JOIN glyph_attachments a ON false
  LEFT JOIN glyph_settings pref ON false
  LEFT JOIN glyph_tracking_budgets b ON false
  LEFT JOIN glyph_contacts contacts ON false
  LEFT JOIN glyph_companies companies ON false
  LEFT JOIN glyph_message_threads threads ON false
  LEFT JOIN glyph_label_imports imports ON false
  LEFT JOIN glyph_deliveries d ON false
  LEFT JOIN glyph_message_attachments ma ON false
  LEFT JOIN glyph_calendar_availability cal ON false
  LEFT JOIN glyph_calendar_booking_offers bo ON false
  LEFT JOIN glyph_calendar_confirmations bc ON false
  LEFT JOIN glyph_calendar_salesforce_conversions sfc ON false
  LEFT JOIN glyph_sequences seq ON false
  LEFT JOIN glyph_sequence_enrollments en ON false
  LEFT JOIN glyph_sequence_attempts att ON false
  LEFT JOIN glyph_read_access ra ON false
  LEFT JOIN glyph_slack_settings sc ON false
  LEFT JOIN glyph_slack_deliveries sd ON false
  LEFT JOIN glyph_discord_deliveries dd ON false
  LEFT JOIN glyph_native_sync_states ns ON false
  LEFT JOIN glyph_salesforce_settings sf ON false
  LEFT JOIN glyph_salesforce_deliveries sfd ON false
  LEFT JOIN glyph_crm_records crm ON false
  LEFT JOIN glyph_salesforce_crm_records sfcrm ON false
  LEFT JOIN glyph_salesforce_crm_sync sfcrms ON false
  LEFT JOIN glyph_mcp_clients mc ON false
  LEFT JOIN glyph_mcp_authorization_codes mcode ON false
   LEFT JOIN glyph_mcp_tokens mt ON false
   LEFT JOIN glyph_individual_batches ib ON false
   LEFT JOIN glyph_individual_drafts ids ON false
   LEFT JOIN glyph_individual_notifications ino ON false
   LEFT JOIN glyph_sequence_groups sg ON false
   LEFT JOIN glyph_sequence_group_members sgm ON false
   LEFT JOIN glyph_company_research_settings crs ON false
   LEFT JOIN glyph_company_research_jobs crj ON false
   LEFT JOIN glyph_event_telemetry tel ON false
   LEFT JOIN glyph_event_classifications cls ON false
    LEFT JOIN glyph_anthropic_skill_runs asr ON false
   LEFT JOIN glyph_privacy_settings prv ON false
   LEFT JOIN glyph_tracking_optouts opt ON false
   LEFT JOIN glyph_tracking_access_log tal ON false LIMIT 0`;

// Constraint/index names are diagnostic labels. Runtime readiness compares
// catalog semantics so equivalent PostgreSQL-generated names remain valid.
const sqlLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;
const sqlTextArray = (values: readonly string[]) =>
  `ARRAY[${values.map(sqlLiteral).join(',')}]::text[]`;
const requiredChecks = databaseCheckContracts
  .map(
    (contract) =>
      `(${sqlLiteral(contract.table)}, ${sqlLiteral(contract.name)}, ${sqlTextArray(contract.expectedExpressions)}, ${sqlTextArray(contract.expectedExpressionMd5s ?? [])})`,
  )
  .join(',\n');
const requiredPrimaryKeys = databasePrimaryKeyContracts
  .map(
    (contract) =>
      `(${sqlLiteral(contract.name)}, ${sqlLiteral(contract.table)}, ${sqlTextArray(contract.columns)})`,
  )
  .join(',\n');
const requiredIndexes = databaseIndexContracts
  .map(
    (contract) =>
      `(${sqlLiteral(contract.name)}, ${sqlLiteral(contract.table)}, ${sqlTextArray(contract.columns)}, ${sqlLiteral(contract.accessMethod)}, ${contract.unique}, ${contract.predicateExpressions.length ? sqlTextArray(contract.predicateExpressions) : 'NULL::text[]'}, ${contract.uniqueConstraint})`,
  )
  .join(',\n');
const requiredReferences = databaseReferenceContracts
  .filter((contract) => contract.rolloutStatus === 'active')
  .map(
    (contract) =>
      `(${sqlLiteral(contract.name)}, ${sqlLiteral(contract.table)}, ${sqlTextArray(contract.columns)}, ${sqlLiteral(contract.referencedTable)}, ${sqlTextArray(contract.referencedColumns)}, ${sqlLiteral(contract.onDelete === 'no action' ? 'a' : 'c')}, ${sqlLiteral('a')}, ${sqlLiteral('s')}, ${contract.deferrable})`,
  )
  .join(',\n');

const integritySql = `WITH required_checks(table_name, name, expected_expressions, expected_expression_md5s) AS (
  VALUES ${requiredChecks}
), required_primary_keys(name, table_name, key_columns) AS (
  VALUES ${requiredPrimaryKeys}
), required_indexes(name, table_name, key_columns, access_method, is_unique, expected_predicates, requires_unique_constraint) AS (
  VALUES ${requiredIndexes}
), required_references(name, table_name, local_columns, reference_table, reference_columns, delete_action, update_action, match_type, is_deferrable) AS (
  VALUES ${requiredReferences}
)
SELECT missing.name
FROM (
  SELECT primary_required.name
  FROM required_primary_keys primary_required
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class tbl ON tbl.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    JOIN pg_index i ON i.indexrelid = c.conindid
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_am am ON am.oid = idx.relam
    WHERE ns.nspname = current_schema()
      AND tbl.relname = primary_required.table_name
      AND c.contype = 'p' AND c.convalidated
      AND NOT c.condeferrable AND NOT c.condeferred
      AND i.indisvalid AND i.indisready AND i.indisprimary AND i.indisunique
      AND i.indimmediate
      AND i.indexprs IS NULL
      AND i.indnkeyatts = cardinality(primary_required.key_columns)
      AND i.indnatts = i.indnkeyatts
      AND am.amname = 'btree'
      AND ARRAY(
        SELECT a.attname::text
        FROM unnest(i.indkey::smallint[]) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = key.attnum
        WHERE key.position <= i.indnkeyatts
        ORDER BY key.position
      ) = primary_required.key_columns
  )
  UNION ALL
  SELECT index_required.name
  FROM required_indexes index_required
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    JOIN pg_am am ON am.oid = idx.relam
    WHERE ns.nspname = current_schema()
      AND tbl.relname = index_required.table_name
      AND i.indisvalid AND i.indisready
      AND i.indisunique = index_required.is_unique
      AND (NOT i.indisunique OR i.indimmediate)
      AND (
        NOT index_required.requires_unique_constraint
        OR EXISTS (
          SELECT 1 FROM pg_constraint u
          WHERE u.conrelid = tbl.oid AND u.conindid = i.indexrelid
            AND u.contype = 'u' AND u.convalidated
            AND NOT u.condeferrable AND NOT u.condeferred
        )
      )
      AND am.amname = index_required.access_method
      AND i.indexprs IS NULL
      AND i.indnkeyatts = cardinality(index_required.key_columns)
      AND i.indnatts = i.indnkeyatts
      AND (
        (
          index_required.expected_predicates IS NULL
          AND i.indpred IS NULL
        )
        OR (
          index_required.expected_predicates IS NOT NULL
          AND i.indpred IS NOT NULL
          AND regexp_replace(
            lower(pg_get_expr(i.indpred, i.indrelid)),
            '[[:space:]]',
            '',
            'g'
          ) = ANY(index_required.expected_predicates)
        )
      )
      AND ARRAY(
        SELECT a.attname::text
        FROM unnest(i.indkey::smallint[]) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = key.attnum
        WHERE key.position <= i.indnkeyatts
        ORDER BY key.position
      ) = index_required.key_columns
  )
  UNION ALL
  SELECT ref_required.name
  FROM required_references ref_required
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class tbl ON tbl.oid = c.conrelid
    JOIN pg_class ref ON ref.oid = c.confrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = current_schema()
      AND tbl.relname = ref_required.table_name
      AND ref.relname = ref_required.reference_table
      AND ref.relnamespace = tbl.relnamespace
      AND c.contype = 'f' AND c.convalidated
      AND c.confdeltype = ref_required.delete_action
      AND c.confupdtype = ref_required.update_action
      AND c.confmatchtype = ref_required.match_type
      AND c.condeferrable = ref_required.is_deferrable
      AND NOT c.condeferred
      AND ARRAY(
        SELECT a.attname::text
        FROM unnest(c.conkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = key.attnum
        ORDER BY key.position
      ) = ref_required.local_columns
      AND ARRAY(
        SELECT a.attname::text
        FROM unnest(c.confkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = ref.oid AND a.attnum = key.attnum
        ORDER BY key.position
      ) = ref_required.reference_columns
  )
  UNION ALL
  SELECT check_required.name
  FROM required_checks check_required
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class tbl ON tbl.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = current_schema()
      AND tbl.relname = check_required.table_name
      AND c.conname = check_required.name
      AND c.contype = 'c'
      AND c.convalidated
      AND (
        regexp_replace(
          lower(pg_get_expr(c.conbin, c.conrelid)),
          '[[:space:]]',
          '',
          'g'
        ) = ANY(check_required.expected_expressions)
        OR (
          md5(regexp_replace(
            lower(pg_get_expr(c.conbin, c.conrelid)),
            '[[:space:]]',
            '',
            'g'
          )) = ANY(check_required.expected_expression_md5s)
        )
      )
  )
) AS missing
LIMIT 1`;

type ReadinessDiagnostic = {
  stage: 'acquire' | 'relations' | 'integrity';
  reason: 'timeout' | 'database_error' | 'integrity_mismatch';
  durationMs: number;
};
export function createReadinessProbe(
  connect: () => Promise<Connection>,
  {
    timeoutMs = 1_000,
    cacheMs = 1_000,
    now = Date.now,
    onFailure = (_detail: ReadinessDiagnostic) => {},
  } = {},
) {
  let cached = { ready: false, until: 0 };
  let pending: Promise<boolean> | undefined;
  let workPending = false;
  const run = async (): Promise<boolean> => {
    const started = now();
    let stage: ReadinessDiagnostic['stage'] = 'acquire';
    const report = (reason: ReadinessDiagnostic['reason']) => {
      // Diagnostics must never change the probe result or expose DB errors.
      try {
        onFailure({ stage, reason, durationMs: Math.max(0, now() - started) });
      } catch {
        /* an observer is not a readiness dependency */
      }
    };
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = async () => {
      const client = await connect();
      try {
        if (expired) return false;
        stage = 'relations';
        await client.query({ text: probeSql, query_timeout: timeoutMs });
        if (expired) return false;
        stage = 'integrity';
        const integrity = (await client.query({
          text: integritySql,
          query_timeout: timeoutMs,
        })) as ProbeResult;
        if (!expired && integrity.rows.length > 0) report('integrity_mismatch');
        return !expired && integrity.rows.length === 0;
      } finally {
        client.release(expired);
      }
    };
    workPending = true;
    const operation = work()
      .catch(() => {
        if (!expired) report('database_error');
        return false;
      })
      .finally(() => {
        workPending = false;
      });
    try {
      return await Promise.race([
        operation,
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => {
            expired = true;
            report('timeout');
            resolve(false);
          }, timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  return (): Promise<boolean> => {
    if (pending) return pending;
    // A timed-out connect may still be queued in the application pool. Do not
    // accumulate one more waiter every probe interval during a database outage.
    if (workPending) return Promise.resolve(false);
    if (now() < cached.until) return Promise.resolve(cached.ready);
    pending = run()
      .then((ready) => {
        cached = { ready, until: now() + cacheMs };
        return ready;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}
