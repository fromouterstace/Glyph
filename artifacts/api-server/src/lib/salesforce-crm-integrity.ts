import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
} from './database-integrity-contract';
const source = 'lib/db/src/schema/glyph-salesforce-crm.ts';
const specs = [
  [
    'glyph_salesforce_crm_records',
    'glyph_salesforce_crm_object_check',
    "(object_type = ANY (ARRAY['Lead'::text, 'Opportunity'::text]))",
    "object_type IN ('Lead','Opportunity')",
  ],
  [
    'glyph_salesforce_crm_sync',
    'glyph_salesforce_crm_sync_object_check',
    "(object_type = ANY (ARRAY['Lead'::text, 'Opportunity'::text]))",
    "object_type IN ('Lead','Opportunity')",
  ],
  [
    'glyph_salesforce_crm_sync',
    'glyph_salesforce_crm_sync_progress_check',
    '((processed >= 0) AND ((expected IS NULL) OR (expected >= 0)))',
    'processed >= 0 AND (expected IS NULL OR expected >= 0)',
  ],
] as const;
export const salesforceCrmCheckContracts: DatabaseCheckContract[] = specs.map(
  ([table, name, expression, predicate]) => ({
    table,
    name,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning: 'Source objects and resumable sync progress remain valid.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase:
      'Lead or Opportunity records and nonnegative checkpoints are accepted.',
    negativeCase:
      'Other object types and negative checkpoint progress are rejected.',
  }),
);
export const salesforceCrmPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  {
    table: 'glyph_salesforce_crm_records',
    name: 'glyph_salesforce_crm_records_pk',
    columns: ['organization_id', 'object_type', 'salesforce_id'],
  },
  {
    table: 'glyph_salesforce_crm_sync',
    name: 'glyph_salesforce_crm_sync_pkey',
    columns: ['object_type'],
  },
];
export const salesforceCrmIndexContracts: DatabaseIndexContract[] = [
  {
    table: 'glyph_salesforce_crm_records',
    name: 'glyph_salesforce_crm_directory_idx',
    columns: [
      'organization_id',
      'object_type',
      'available',
      'name',
      'salesforce_id',
    ],
    unique: false,
    uniqueConstraint: false,
    accessMethod: 'btree',
    predicateExpressions: [],
  },
  {
    table: 'glyph_salesforce_crm_records',
    name: 'glyph_salesforce_crm_company_idx',
    columns: [
      'organization_id',
      'available',
      'company_key',
      'salesforce_id',
    ],
    unique: false,
    uniqueConstraint: false,
    accessMethod: 'btree',
    predicateExpressions: [],
  },
];
