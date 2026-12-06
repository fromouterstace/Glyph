import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';

const settings = 'glyph_salesforce_calendar_click_settings';
const deliveries = 'glyph_salesforce_calendar_click_deliveries';
const source = 'lib/db/src/schema/glyph-salesforce.ts';

function check(
  name: string,
  table: string,
  expression: string,
  predicate: string,
  positiveCase: string,
  negativeCase: string,
): DatabaseCheckContract {
  return {
    name,
    table,
    source,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning: 'Calendar-click settings and Salesforce updates remain bounded.',
    expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
    violationPredicate: predicate,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${predicate})`,
    positiveCase,
    negativeCase,
  };
}

export const salesforceCalendarClickCheckContracts: DatabaseCheckContract[] = [
  check(
    `${settings}_consent_check`,
    settings,
    "((enabled = false) OR ((enabled_since IS NOT NULL) AND (consent_id IS NOT NULL) AND (organization_id IS NOT NULL) AND (user_id IS NOT NULL) AND (url <> ''::text)))",
    "enabled = false OR (enabled_since IS NOT NULL AND consent_id IS NOT NULL AND organization_id IS NOT NULL AND user_id IS NOT NULL AND url <> '')",
    'Disabled configuration or fully pinned enabled consent is accepted.',
    'Enabling without a complete pinned identity and URL is rejected.',
  ),
  check(
    `${deliveries}_status_check`,
    deliveries,
    "(status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'uncertain'::text, 'suppressed'::text, 'blocked'::text, 'unmatched'::text]))",
    "status IN ('pending','sending','sent','uncertain','suppressed','blocked','unmatched')",
    'A supported delivery state is accepted.',
    'An unknown delivery state is rejected.',
  ),
  check(
    `${deliveries}_attempts_check`,
    deliveries,
    '((attempts >= 0) AND (attempts <= 8))',
    'attempts BETWEEN 0 AND 8',
    'A bounded attempt count is accepted.',
    'An attempt count above eight is rejected.',
  ),
  check(
    `${deliveries}_claim_check`,
    deliveries,
    "((status <> ALL (ARRAY['sending'::text, 'sent'::text, 'uncertain'::text])) OR (attempts > 0))",
    "status NOT IN ('sending','sent','uncertain') OR attempts > 0",
    'An unclaimed pending state or attempted claimed state is accepted.',
    'A claimed state with zero attempts is rejected.',
  ),
  check(
    `${deliveries}_sent_lead_check`,
    deliveries,
    "((status <> 'sent'::text) OR (lead_id IS NOT NULL))",
    "status <> 'sent' OR lead_id IS NOT NULL",
    'A sent update with its matched Lead ID is accepted.',
    'A sent update without a Lead ID is rejected.',
  ),
];

export const salesforceCalendarClickPrimaryKeyContracts: DatabasePrimaryKeyContract[] =
  [
    { name: `${settings}_pkey`, table: settings, columns: ['owner_id'] },
    { name: `${deliveries}_pkey`, table: deliveries, columns: ['message_id'] },
  ];

export const salesforceCalendarClickIndexContracts: DatabaseIndexContract[] = [
  {
    name: 'glyph_salesforce_calendar_click_event_idx',
    table: deliveries,
    columns: ['event_id'],
    accessMethod: 'btree',
    unique: true,
    uniqueConstraint: false,
    predicateExpressions: [],
  },
  {
    name: 'glyph_salesforce_calendar_click_due_idx',
    table: deliveries,
    columns: ['status', 'next_at', 'message_id'],
    accessMethod: 'btree',
    unique: false,
    uniqueConstraint: false,
    predicateExpressions: [],
  },
];

function reference(
  name: string,
  column: string,
  parent: string,
): DatabaseReferenceContract {
  const alias = parent === 'glyph_messages' ? 'm' : 'e';
  return {
    rolloutStatus: 'active',
    name,
    table: deliveries,
    columns: [column],
    referencedTable: parent,
    referencedColumns: ['id'],
    onDelete: 'cascade',
    onUpdate: 'no action',
    matchType: 'simple',
    deferrable: false,
    enforcementOwner: 'PostgreSQL foreign key',
    meaning: 'A calendar-click update refers only to retained Glyph activity.',
    source,
    positiveCase: 'A retained message or click event can be queued.',
    negativeCase: 'A missing message or event is rejected.',
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${deliveries} d LEFT JOIN ${parent} ${alias} ON d.${column} = ${alias}.id WHERE ${alias}.id IS NULL`,
  };
}

export const salesforceCalendarClickReferenceContracts: DatabaseReferenceContract[] =
  [
    reference(
      `${deliveries}_message_id_glyph_messages_id_fk`,
      'message_id',
      'glyph_messages',
    ),
    reference(
      `${deliveries}_event_id_glyph_events_id_fk`,
      'event_id',
      'glyph_events',
    ),
  ];
