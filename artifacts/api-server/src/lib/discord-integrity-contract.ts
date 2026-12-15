import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-types';

const source = 'lib/db/src/schema/glyph-discord.ts';
const table = 'glyph_discord_deliveries';

const checks: Array<
  [string, string, string, string, string, string]
> = [
  [
    'status',
    "(status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'uncertain'::text, 'suppressed'::text, 'blocked'::text]))",
    "status IN ('pending','sending','sent','uncertain','suppressed','blocked')",
    'Supported delivery states remain explicit.',
    'Pending and sent states are accepted.',
    'An unsupported state is rejected.',
  ],
  [
    'attempts',
    '((attempts >= 0) AND (attempts <= 3))',
    'attempts BETWEEN 0 AND 3',
    'Provider submissions remain bounded.',
    'Zero through three attempts are accepted.',
    'A fourth attempt is rejected.',
  ],
  [
    'claim',
    "((status <> ALL (ARRAY['sending'::text, 'uncertain'::text, 'sent'::text])) OR (attempts > 0))",
    "status NOT IN ('sending','uncertain','sent') OR attempts > 0",
    'A claimed or completed delivery must have an attempt.',
    'A pending delivery may have no attempts.',
    'Sending, uncertain or sent with zero attempts is rejected.',
  ],
];

export const discordCheckContracts: DatabaseCheckContract[] = checks.map(
  ([suffix, expression, predicate, meaning, positiveCase, negativeCase]) => ({
    name: `${table}_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning,
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase,
    negativeCase,
  }),
);

export const discordPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  { table, name: `${table}_pkey`, columns: ['event_id'] },
];

export const discordIndexContracts: DatabaseIndexContract[] = [
  {
    table,
    name: `${table}_due_idx`,
    columns: ['status', 'next_at', 'event_id'],
    unique: false,
    uniqueConstraint: false,
    accessMethod: 'btree',
    predicateExpressions: [],
  },
];

export const discordReferenceContracts: DatabaseReferenceContract[] = [
  {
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
    meaning:
      'Every queued Discord post references an actual event; account ownership is derived through its message.',
    positiveCase: 'An existing event is accepted.',
    negativeCase: 'An orphan event ID is rejected.',
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} d LEFT JOIN glyph_events e ON d.event_id=e.id WHERE e.id IS NULL`,
  },
];
