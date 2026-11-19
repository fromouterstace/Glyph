import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';
const source = 'lib/db/src/schema/glyph-slack.ts';
const table = 'glyph_slack_deliveries';
const specs = [
  [
    'status',
    "(status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'uncertain'::text, 'suppressed'::text, 'blocked'::text]))",
    "status IN ('pending','sending','sent','uncertain','suppressed','blocked')",
  ],
  [
    'attempts',
    '((attempts >= 0) AND (attempts <= 8))',
    'attempts BETWEEN 0 AND 8',
  ],
  [
    'sent',
    "((status <> 'sent'::text) OR ((slack_ts IS NOT NULL) AND (attempts > 0)))",
    "status <> 'sent' OR (slack_ts IS NOT NULL AND attempts > 0)",
  ],
  [
    'claim',
    "((status <> ALL (ARRAY['sending'::text, 'uncertain'::text])) OR (attempts > 0))",
    "status NOT IN ('sending','uncertain') OR attempts > 0",
  ],
] as const;
export const slackCheckContracts: DatabaseCheckContract[] = specs.map(
  ([suffix, expression, predicate]) => ({
    name: `glyph_slack_deliveries_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning:
      'Slack outbox states, bounded attempts and send confirmations remain consistent.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase:
      'A valid pending row or confirmed attempted send is accepted.',
    negativeCase:
      'Unsupported states, excessive attempts and unconfirmed sent states are rejected.',
  }),
);
export const slackPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  { table, name: `${table}_pkey`, columns: ['event_id'] },
  {
    table: 'glyph_slack_settings',
    name: 'glyph_slack_settings_pkey',
    columns: ['owner_id'],
  },
];
export const slackIndexContracts: DatabaseIndexContract[] = [
  {
    table,
    name: 'glyph_slack_deliveries_due_idx',
    columns: ['status', 'next_at', 'event_id'],
    unique: false,
    uniqueConstraint: false,
    accessMethod: 'btree',
    predicateExpressions: [],
  },
];
export const slackReferenceContracts: DatabaseReferenceContract[] = [
  {
    name: 'glyph_slack_deliveries_event_id_glyph_events_id_fk',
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
    meaning:
      'Every outbox item references one actual event; its owner is derived through the event message.',
    positiveCase: 'An existing event is accepted.',
    negativeCase: 'An orphan event ID is rejected.',
    preflightSql:
      'SELECT count(*)::bigint AS violations FROM glyph_slack_deliveries d LEFT JOIN glyph_events e ON e.id=d.event_id WHERE e.id IS NULL',
  },
];
