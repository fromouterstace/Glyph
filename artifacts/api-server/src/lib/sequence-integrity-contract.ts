import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';

const source = 'lib/db/src/schema/glyph-sequences.ts';
const checkSpecs = [
  [
    'glyph_sequences_status_check',
    'glyph_sequences',
    "(status = ANY (ARRAY['active'::text, 'paused'::text, 'archived'::text]))",
    "status IN ('active','paused','archived')",
  ],
  [
    'glyph_sequences_steps_check',
    'glyph_sequences',
    "((jsonb_typeof(steps) = 'array'::text) AND ((jsonb_array_length(steps) >= 1) AND (jsonb_array_length(steps) <= 12)))",
    "jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 12",
  ],
  [
    'glyph_sequence_enrollments_status_check',
    'glyph_sequence_enrollments',
    "(status = ANY (ARRAY['active'::text, 'processing'::text, 'paused'::text, 'replied'::text, 'completed'::text, 'cancelled'::text, 'needs_attention'::text]))",
    "status IN ('active','processing','paused','replied','completed','cancelled','needs_attention')",
  ],
  [
    'glyph_sequence_enrollments_steps_check',
    'glyph_sequence_enrollments',
    "((jsonb_typeof(steps) = 'array'::text) AND ((jsonb_array_length(steps) >= 1) AND (jsonb_array_length(steps) <= 12)) AND ((next_step >= 0) AND (next_step <= jsonb_array_length(steps))))",
    "jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 12 AND next_step BETWEEN 0 AND jsonb_array_length(steps)",
  ],
  [
    'glyph_sequence_enrollments_claim_check',
    'glyph_sequence_enrollments',
    "((status <> 'processing'::text) OR (claimed_at IS NOT NULL))",
    "status <> 'processing' OR claimed_at IS NOT NULL",
  ],
  [
    'glyph_sequence_attempts_step_check',
    'glyph_sequence_attempts',
    '((step >= 0) AND (step <= 11))',
    'step BETWEEN 0 AND 11',
  ],
] as const;
export const sequenceCheckContracts: DatabaseCheckContract[] = checkSpecs.map(
  ([name, table, expression, predicate]) => ({
    name,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning: `Enforce the reviewed ${name} state or bounds.`,
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase: 'A supported state and bounded sequence step are accepted.',
    negativeCase:
      'An unsupported state, out-of-range step or missing processing claim is rejected.',
  }),
);
export const sequencePrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  'glyph_read_access',
  'glyph_sequences',
  'glyph_sequence_enrollments',
  'glyph_sequence_attempts',
].map((table) => ({ table, name: `${table}_pkey`, columns: ['id'] }));

const indexSpecs: [string, string, string[], boolean, boolean][] = [
  [
    'glyph_sequence_attempts_owner_created_idx',
    'glyph_sequence_attempts',
    ['owner_id', 'created_at'],
    false,
    false,
  ],
  [
    'glyph_read_access_owner_idx',
    'glyph_read_access',
    ['owner_id', 'created_at'],
    false,
    false,
  ],
  [
    'glyph_read_access_token_idx',
    'glyph_read_access',
    ['token_hash'],
    true,
    false,
  ],
  [
    'glyph_sequences_owner_id_key',
    'glyph_sequences',
    ['owner_id', 'id'],
    true,
    true,
  ],
  [
    'glyph_sequences_owner_idx',
    'glyph_sequences',
    ['owner_id', 'created_at'],
    false,
    false,
  ],
  [
    'glyph_sequence_enrollments_owner_id_key',
    'glyph_sequence_enrollments',
    ['owner_id', 'id'],
    true,
    true,
  ],
  [
    'glyph_sequence_enrollments_contact_idx',
    'glyph_sequence_enrollments',
    ['sequence_id', 'contact_email'],
    true,
    false,
  ],
  [
    'glyph_sequence_enrollments_due_idx',
    'glyph_sequence_enrollments',
    ['status', 'next_at'],
    false,
    false,
  ],
  [
    'glyph_sequence_attempts_step_idx',
    'glyph_sequence_attempts',
    ['enrollment_id', 'step'],
    true,
    false,
  ],
];
export const sequenceIndexContracts: DatabaseIndexContract[] = indexSpecs.map(
  ([name, table, columns, unique, uniqueConstraint]) => ({
    name,
    table,
    columns,
    unique,
    uniqueConstraint,
    accessMethod: 'btree',
    predicateExpressions: [],
  }),
);
const referenceSpecs: [string, string, string[], string, string[]][] = [
  [
    'glyph_sequence_enrollments_sequence_fk',
    'glyph_sequence_enrollments',
    ['owner_id', 'sequence_id'],
    'glyph_sequences',
    ['owner_id', 'id'],
  ],
  [
    'glyph_sequence_enrollments_contact_fk',
    'glyph_sequence_enrollments',
    ['owner_id', 'contact_email'],
    'glyph_contacts',
    ['owner_id', 'email'],
  ],
  [
    'glyph_sequence_attempts_enrollment_fk',
    'glyph_sequence_attempts',
    ['owner_id', 'enrollment_id'],
    'glyph_sequence_enrollments',
    ['owner_id', 'id'],
  ],
  [
    'glyph_sequence_attempts_message_fk',
    'glyph_sequence_attempts',
    ['owner_id', 'message_id'],
    'glyph_messages',
    ['owner_id', 'id'],
  ],
];
export const sequenceReferenceContracts: DatabaseReferenceContract[] =
  referenceSpecs.map(
    ([name, table, columns, referencedTable, referencedColumns]) => ({
      name,
      table,
      columns,
      referencedTable,
      referencedColumns,
      source,
      rolloutStatus: 'active',
      onDelete: 'no action',
      onUpdate: 'no action',
      matchType: 'simple',
      deferrable: false,
      enforcementOwner: 'PostgreSQL composite foreign key',
      meaning:
        'Sequence records can reference only matching records owned by the same account.',
      positiveCase: 'An existing same-owner parent record is accepted.',
      negativeCase: 'A missing or different-owner parent record is rejected.',
      preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} child LEFT JOIN ${referencedTable} parent ON ${columns.map((c, i) => `child.${c} = parent.${referencedColumns[i]}`).join(' AND ')} WHERE parent.${referencedColumns[0]} IS NULL`,
    }),
  );
