import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';
const source = 'lib/db/src/schema/glyph-salesforce.ts';
const table = 'glyph_salesforce_deliveries';
const specs = [
  [
    'status',
    "(status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'uncertain'::text, 'suppressed'::text, 'blocked'::text, 'unmatched'::text]))",
    "status IN ('pending','sending','sent','uncertain','suppressed','blocked','unmatched')",
  ],
  [
    'attempts',
    '((attempts >= 0) AND (attempts <= 8))',
    'attempts BETWEEN 0 AND 8',
  ],
  [
    'claim',
    "((status <> ALL (ARRAY['sending'::text, 'sent'::text, 'uncertain'::text])) OR (attempts > 0))",
    "status NOT IN ('sending','sent','uncertain') OR attempts > 0",
  ],
] as const;
export const salesforceCheckContracts: DatabaseCheckContract[] = specs.map(
  ([suffix, expression, predicate]) => ({
    name: `${table}_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning:
      'Salesforce durable delivery status and attempt bounds remain valid.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase: 'A valid pending or attempted row is accepted.',
    negativeCase:
      'Unknown states, excessive attempts and unclaimed sending states are rejected.',
  }),
);
export const salesforcePrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  { table, name: `${table}_pkey`, columns: ['event_id'] },
  {
    table: 'glyph_salesforce_settings',
    name: 'glyph_salesforce_settings_pkey',
    columns: ['owner_id'],
  },
];
export const salesforceIndexContracts: DatabaseIndexContract[] = [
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
export const salesforceReferenceContracts: DatabaseReferenceContract[] = [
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
    meaning: 'Activity owner derives from a real event and its stored message.',
    positiveCase: 'An existing event can be queued.',
    negativeCase: 'An orphan event is rejected.',
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} d LEFT JOIN glyph_events e ON e.id=d.event_id WHERE e.id IS NULL`,
  },
];
