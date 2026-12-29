import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-types';

const source = 'lib/db/src/schema/glyph-tracking-intelligence.ts';
const verdicts = 'glyph_event_classifications';
const kinds =
  "'LIKELY_HUMAN','LIKELY_AUTOMATED','PRIVACY_PROXY','SECURITY_SCANNER','SENDER_SELF_OPEN','UNKNOWN'";

const checks: Array<[string, string, string, string, string]> = [
  [
    verdicts,
    'kind',
    `(classification = ANY (ARRAY[${kinds.replaceAll(',', '::text, ')}::text]))`,
    `classification IN (${kinds})`,
    'Only supported classifications are stored.',
  ],
  [
    verdicts,
    'confidence',
    '((confidence >= 0) AND (confidence <= 100))',
    'confidence BETWEEN 0 AND 100',
    'Heuristic confidence stays between 0 and 100.',
  ],
  [
    'glyph_privacy_settings',
    'retention',
    '((retention_days >= 1) AND (retention_days <= 365))',
    'retention_days BETWEEN 1 AND 365',
    'Raw values always have a bounded retention period.',
  ],
];

export const trackingCheckContracts: DatabaseCheckContract[] = checks.map(
  ([table, suffix, expression, predicate, meaning]) => ({
    name: `${table}_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning,
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase: 'A supported value is accepted.',
    negativeCase: 'An unsupported value is rejected.',
  }),
);

export const trackingPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  {
    table: 'glyph_event_telemetry',
    name: 'glyph_event_telemetry_pkey',
    columns: ['event_id'],
  },
  {
    table: verdicts,
    name: `${verdicts}_event_id_version_pk`,
    columns: ['event_id', 'version'],
  },
  {
    table: 'glyph_privacy_settings',
    name: 'glyph_privacy_settings_pkey',
    columns: ['owner_id'],
  },
  {
    table: 'glyph_tracking_optouts',
    name: 'glyph_tracking_optouts_owner_id_email_pk',
    columns: ['owner_id', 'email'],
  },
  {
    table: 'glyph_tracking_access_log',
    name: 'glyph_tracking_access_log_pkey',
    columns: ['id'],
  },
];

const index = (
  table: string,
  suffix: string,
  columns: string[],
): DatabaseIndexContract => ({
  table,
  name: `${table}_${suffix}_idx`,
  columns,
  unique: false,
  uniqueConstraint: false,
  accessMethod: 'btree',
  predicateExpressions: [],
});

export const trackingIndexContracts: DatabaseIndexContract[] = [
  index('glyph_event_telemetry', 'expiry', ['expires_at']),
  index('glyph_event_telemetry', 'owner', ['owner_id', 'captured_at']),
  index('glyph_tracking_access_log', 'owner', ['owner_id', 'created_at']),
];

export const trackingReferenceContracts: DatabaseReferenceContract[] = [
  'glyph_event_telemetry',
  verdicts,
].map((table) => ({
  name: `${table}_event_id_glyph_events_id_fk`,
  table,
  source,
  columns: ['event_id'],
  referencedTable: 'glyph_events',
  referencedColumns: ['id'],
  rolloutStatus: 'active',
  onDelete: 'no action',
  onUpdate: 'no action',
  matchType: 'simple',
  deferrable: false,
  enforcementOwner: 'PostgreSQL foreign key',
  meaning: 'Technical details and verdicts always belong to a recorded event.',
  positiveCase: 'An existing event is accepted.',
  negativeCase: 'An orphan event ID is rejected.',
  preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} t LEFT JOIN glyph_events e ON t.event_id=e.id WHERE e.id IS NULL`,
}));
