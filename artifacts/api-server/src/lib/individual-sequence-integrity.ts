import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';

const source = 'lib/db/src/schema/glyph-individual-sequences.ts';
const batches = 'glyph_individual_batches';
const drafts = 'glyph_individual_drafts';
const notifications = 'glyph_individual_notifications';
const checks = [
  [
    batches,
    'count',
    "((jsonb_typeof(lead_ids) = 'array'::text) AND ((jsonb_array_length(lead_ids) >= 1) AND (jsonb_array_length(lead_ids) <= 200)))",
    "jsonb_typeof(lead_ids)='array' AND jsonb_array_length(lead_ids) BETWEEN 1 AND 200",
  ],
  [
    batches,
    'status',
    "(status = ANY (ARRAY['open'::text, 'complete'::text]))",
    "status IN ('open','complete')",
  ],
  [
    drafts,
    'approval',
    "((status <> 'approved'::text) OR ((approved_by IS NOT NULL) AND (approved_at IS NOT NULL) AND (sequence_id IS NOT NULL) AND (enrollment_id IS NOT NULL)))",
    "status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND sequence_id IS NOT NULL AND enrollment_id IS NOT NULL)",
  ],
  [drafts, 'revision', '(revision > 0)', 'revision > 0'],
  [
    drafts,
    'status',
    "(status = ANY (ARRAY['pending_review'::text, 'approved'::text]))",
    "status IN ('pending_review','approved')",
  ],
  [
    drafts,
    'steps',
    "((jsonb_typeof(steps) = 'array'::text) AND ((jsonb_array_length(steps) >= 1) AND (jsonb_array_length(steps) <= 12)))",
    "jsonb_typeof(steps)='array' AND jsonb_array_length(steps) BETWEEN 1 AND 12",
  ],
  [
    drafts,
    'zone',
    "(time_zone_source = ANY (ARRAY['salesforce'::text, 'fallback'::text]))",
    "time_zone_source IN ('salesforce','fallback')",
  ],
  [
    notifications,
    'channel',
    "(channel = ANY (ARRAY['email'::text, 'slack'::text]))",
    "channel IN ('email','slack')",
  ],
  [
    notifications,
    'status',
    "(status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'uncertain'::text, 'failed'::text]))",
    "status IN ('pending','sending','sent','uncertain','failed')",
  ],
] as const;

export const individualCheckContracts: DatabaseCheckContract[] = checks.map(
  ([table, suffix, expression, predicate]) => ({
    name: `${table}_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning: `Enforce the reviewed individual sequence ${suffix} bounds.`,
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase: 'Reviewed bounded drafts and supported states are accepted.',
    negativeCase:
      'Unsupported states, missing approval evidence and out-of-range arrays are rejected.',
  }),
);
export const individualPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  batches,
  drafts,
  notifications,
].map((table) => ({ name: `${table}_pkey`, table, columns: ['id'] }));

const indexes: [string, string, string[], boolean][] = [
  [batches, 'owner_key', ['owner_id', 'id'], true],
  [batches, 'external_key', ['owner_id', 'external_id'], true],
  [drafts, 'lead_key', ['batch_id', 'lead_id'], true],
  [drafts, 'review_idx', ['owner_id', 'status', 'created_at'], false],
  [notifications, 'channel_key', ['batch_id', 'channel'], true],
  [notifications, 'status_idx', ['status', 'updated_at'], false],
];
export const individualIndexContracts: DatabaseIndexContract[] = indexes.map(
  ([table, suffix, columns, unique]) => ({
    name: `${table}_${suffix}`,
    table,
    columns,
    unique,
    uniqueConstraint: unique,
    accessMethod: 'btree',
    predicateExpressions: [],
  }),
);
export const individualReferenceContracts: DatabaseReferenceContract[] = [
  drafts,
  notifications,
].map((table) => ({
  name: `${table}_batch_fk`,
  table,
  columns: ['owner_id', 'batch_id'],
  referencedTable: batches,
  referencedColumns: ['owner_id', 'id'],
  source,
  rolloutStatus: 'active',
  onDelete: 'no action',
  onUpdate: 'no action',
  matchType: 'simple',
  deferrable: false,
  enforcementOwner: 'PostgreSQL composite foreign key',
  meaning:
    'Individual drafts and alerts can reference only a same-owner batch.',
  positiveCase: 'An existing same-owner batch is accepted.',
  negativeCase: 'Missing and cross-owner batches are rejected.',
  preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} child LEFT JOIN ${batches} parent ON child.owner_id=parent.owner_id AND child.batch_id=parent.id WHERE parent.id IS NULL`,
}));
