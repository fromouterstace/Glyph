import type {
  DatabaseCheckContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';
const table = 'glyph_crm_records';
const source = 'lib/db/src/schema/glyph-crm.ts';
const specs = [
  [
    'stage',
    "((stage IS NULL) OR (stage = ANY (ARRAY['GTM Lead'::text, 'GTM Qualified Lead'::text, 'Sales Lead'::text, 'Sales Qualified Lead'::text, 'Sales Opportunity'::text, 'Sales Qualified Opportunity'::text, 'Closed Opportunity'::text, 'Sales Opportunity Nurture'::text, 'Sales Opportunity Ghost'::text, 'GTM Nurture'::text, 'Marketing Qualified Lead'::text, 'Marketing Qualified Opportunity'::text, 'Marketing Lead'::text, 'Marketing Opportunity'::text])))",
    "stage IS NULL OR stage IN ('GTM Lead','GTM Qualified Lead','Sales Lead','Sales Qualified Lead','Sales Opportunity','Sales Qualified Opportunity','Closed Opportunity','Sales Opportunity Nurture','Sales Opportunity Ghost','GTM Nurture','Marketing Qualified Lead','Marketing Qualified Opportunity','Marketing Lead','Marketing Opportunity')",
  ],
  [
    'outcome',
    "(((NOT (stage IS DISTINCT FROM 'Closed Opportunity'::text)) AND (closed_outcome = ANY (ARRAY['Lost'::text, 'Won'::text])) AND (closed_outcome IS NOT NULL)) OR ((stage IS DISTINCT FROM 'Closed Opportunity'::text) AND (closed_outcome IS NULL)))",
    "(stage IS NOT DISTINCT FROM 'Closed Opportunity' AND closed_outcome IN ('Lost','Won') AND closed_outcome IS NOT NULL) OR (stage IS DISTINCT FROM 'Closed Opportunity' AND closed_outcome IS NULL)",
  ],
  ['notes', '(length(notes) <= 10000)', 'length(notes) <= 10000'],
] as const;
export const crmCheckContracts: DatabaseCheckContract[] = specs.map(
  ([suffix, expression, predicate]) => ({
    name: `glyph_crm_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning:
      'Exact CRM stages, valid closed outcomes and bounded notes are enforced.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase:
      'Automatic stage or an exact manual stage with its matching outcome is accepted.',
    negativeCase:
      'Unknown stages, unmatched outcomes and oversized notes are rejected.',
  }),
);
export const crmPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  {
    table,
    name: 'glyph_crm_records_pkey',
    columns: ['owner_id', 'contact_email'],
  },
];
export const crmReferenceContracts: DatabaseReferenceContract[] = [
  {
    table,
    source,
    name: 'glyph_crm_records_owner_id_contact_email_glyph_contacts_owner_id_email_fk',
    columns: ['owner_id', 'contact_email'],
    referencedTable: 'glyph_contacts',
    referencedColumns: ['owner_id', 'email'],
    rolloutStatus: 'active',
    onDelete: 'no action',
    onUpdate: 'no action',
    matchType: 'simple',
    deferrable: false,
    enforcementOwner: 'PostgreSQL composite foreign key',
    meaning: 'A CRM record must reference an actual Contact of the same owner.',
    positiveCase: 'An existing owner/contact pair is accepted.',
    negativeCase: 'Cross-owner or orphan CRM records are rejected.',
    preflightSql:
      'SELECT count(*)::bigint AS violations FROM glyph_crm_records r LEFT JOIN glyph_contacts c ON c.owner_id=r.owner_id AND c.email=r.contact_email WHERE c.id IS NULL',
  },
];
