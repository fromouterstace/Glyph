import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
} from './database-integrity-contract';
const table = 'glyph_company_research_jobs';
const source = 'lib/db/src/schema/glyph-company-research.ts';
export const researchPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  { name: `${table}_pkey`, table, columns: ['id'] },
  {
    name: 'glyph_company_research_settings_pkey',
    table: 'glyph_company_research_settings',
    columns: ['owner_id'],
  },
];
export const researchIndexContracts: DatabaseIndexContract[] = [
  ['company', ['owner_id', 'company_id'], true, []],
  ['claim', ['owner_id', 'claim_id'], true, ['(claim_idisnotnull)']],
  ['queue', ['owner_id', 'status', 'created_at'], false, []],
  ['results', ['company_id', 'completed_at'], false, []],
].map(([suffix, columns, unique, predicateExpressions]) => ({
  name: `glyph_company_research_${suffix}_idx`,
  table,
  columns: columns as string[],
  unique: unique as boolean,
  uniqueConstraint: false,
  accessMethod: 'btree',
  predicateExpressions: predicateExpressions as string[],
}));
const checks = [
  [
    'status',
    "(status = ANY (ARRAY['observed'::text, 'pending'::text, 'claimed'::text, 'completed'::text, 'failed'::text]))",
    "status IN ('observed','pending','claimed','completed','failed')",
  ],
  [
    'attempts',
    '((attempts >= 0) AND (attempts <= 5))',
    'attempts BETWEEN 0 AND 5',
  ],
  [
    'claim',
    "((status <> 'claimed'::text) OR ((claim_id IS NOT NULL) AND (claim_expires_at IS NOT NULL)))",
    "status <> 'claimed' OR (claim_id IS NOT NULL AND claim_expires_at IS NOT NULL)",
  ],
  [
    'complete',
    "((status <> 'completed'::text) OR ((result IS NOT NULL) AND (result_hash IS NOT NULL) AND (completed_at IS NOT NULL)))",
    "status <> 'completed' OR (result IS NOT NULL AND result_hash IS NOT NULL AND completed_at IS NOT NULL)",
  ],
];
export const researchCheckContracts: DatabaseCheckContract[] = checks.map(
  ([suffix, expression, predicate]) => ({
    name: `glyph_company_research_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning:
      'Research state has bounded claims and durable completion evidence.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase:
      'A pending job, a bounded claim, or evidenced completion is accepted.',
    negativeCase:
      'Unknown states, unbounded attempts, and missing claim/completion data are rejected.',
  }),
);
