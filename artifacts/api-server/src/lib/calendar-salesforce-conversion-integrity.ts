import type { DatabaseCheckContract } from './database-integrity-contract';

const table = 'glyph_calendar_salesforce_conversions';
const source = 'lib/db/src/schema/glyph-calendar-salesforce-conversions.ts';

const checks = [
  [
    'status',
    "(status = ANY (ARRAY['queued'::text, 'processing'::text, 'retry'::text, 'converted'::text, 'already_converted'::text, 'no_match'::text, 'ambiguous'::text, 'blocked'::text]))",
    "status IN ('queued','processing','retry','converted','already_converted','no_match','ambiguous','blocked')",
    'Every supported conversion queue state is accepted.',
    'Unknown queue states are rejected.',
  ],
  [
    'lease',
    "(((status = 'processing'::text) AND (lease_token IS NOT NULL) AND (lease_until IS NOT NULL)) OR ((status <> 'processing'::text) AND (lease_token IS NULL) AND (lease_until IS NULL)))",
    "(status = 'processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (status <> 'processing' AND lease_token IS NULL AND lease_until IS NULL)",
    'Processing rows have both lease fields; other states have neither.',
    'A processing row without its full lease is rejected.',
  ],
  [
    'identity',
    '(((organization_id IS NULL) AND (user_id IS NULL)) OR ((organization_id IS NOT NULL) AND (user_id IS NOT NULL)))',
    '(organization_id IS NULL AND user_id IS NULL) OR (organization_id IS NOT NULL AND user_id IS NOT NULL)',
    'A Salesforce connection identity is either wholly unset or fully pinned.',
    'A partial Salesforce connection identity is rejected.',
  ],
  [
    'payload',
    "(((status = ANY (ARRAY['queued'::text, 'processing'::text, 'retry'::text])) AND (length(encrypted_payload) > 0)) OR ((status = ANY (ARRAY['converted'::text, 'already_converted'::text, 'no_match'::text, 'ambiguous'::text, 'blocked'::text])) AND (encrypted_payload = ''::text)))",
    "(status IN ('queued','processing','retry') AND length(encrypted_payload) > 0) OR (status IN ('converted','already_converted','no_match','ambiguous','blocked') AND encrypted_payload = '')",
    'Guest identity remains encrypted while work is active and is erased at terminal states.',
    'Active rows without payload or terminal rows retaining it are rejected.',
  ],
  [
    'opportunity',
    "((status <> 'converted'::text) OR (opportunity_id IS NOT NULL))",
    "status <> 'converted' OR opportunity_id IS NOT NULL",
    'A confirmed new conversion retains its Salesforce Opportunity ID.',
    'A converted state without an Opportunity ID is rejected.',
  ],
] as const;

export const calendarSalesforceConversionCheckContracts: DatabaseCheckContract[] =
  checks.map(([suffix, expression, predicate, positiveCase, negativeCase]) => ({
    name: `${table}_${suffix}_check`,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning: 'A durable Salesforce conversion job has a valid safe state.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase,
    negativeCase,
  }));
