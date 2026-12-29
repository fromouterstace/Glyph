import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-types';
export type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-types';
import {
  sequenceCheckContracts,
  sequenceIndexContracts,
  sequencePrimaryKeyContracts,
  sequenceReferenceContracts,
} from './sequence-integrity-contract';
import {
  slackCheckContracts,
  slackIndexContracts,
  slackPrimaryKeyContracts,
  slackReferenceContracts,
} from './slack-integrity-contract';
import {
  discordCheckContracts,
  discordIndexContracts,
  discordPrimaryKeyContracts,
  discordReferenceContracts,
} from './discord-integrity-contract';
import {
  trackingCheckContracts,
  trackingIndexContracts,
  trackingPrimaryKeyContracts,
  trackingReferenceContracts,
} from './tracking-integrity-contract';
import {
  crmCheckContracts,
  crmPrimaryKeyContracts,
  crmReferenceContracts,
} from './crm-integrity-contract';
import {
  salesforceCheckContracts,
  salesforceIndexContracts,
  salesforcePrimaryKeyContracts,
  salesforceReferenceContracts,
} from './salesforce-integrity-contract';
import {
  salesforceCrmCheckContracts,
  salesforceCrmIndexContracts,
  salesforceCrmPrimaryKeyContracts,
} from './salesforce-crm-integrity';
import { calendarSalesforceConversionCheckContracts } from './calendar-salesforce-conversion-integrity';
import {
  individualCheckContracts,
  individualPrimaryKeyContracts,
  individualIndexContracts,
  individualReferenceContracts,
} from './individual-sequence-integrity';
import {
  sequenceGroupCheckContracts,
  sequenceGroupPrimaryKeyContracts,
  sequenceGroupIndexContracts,
  sequenceGroupReferenceContracts,
} from './sequence-group-integrity';
import {
  researchCheckContracts,
  researchIndexContracts,
  researchPrimaryKeyContracts,
} from './company-research-integrity';
import { nativeSyncPrimaryKeyContracts } from './native-sync-integrity-contract';

function check(
  name: string,
  table: string,
  meaning: string,
  source: string,
  expectedExpressions: readonly string[],
  violationPredicate: string,
  positiveCase: string,
  negativeCase: string,
  expectedExpressionMd5s?: readonly string[],
): DatabaseCheckContract {
  return {
    name,
    table,
    enforcementOwner: 'PostgreSQL CHECK constraint',
    meaning,
    source,
    expectedExpressions,
    expectedExpressionMd5s,
    violationPredicate,
    positiveCase,
    negativeCase,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} WHERE NOT (${violationPredicate})`,
  };
}

// pg_get_expr may format the same associative weekday predicate differently
// across dev/prod catalogs. Only those two reviewed forms are accepted.
export const databaseCheckContracts: readonly DatabaseCheckContract[] = [
  check(
    'glyph_anthropic_skill_runs_status_check',
    'glyph_anthropic_skill_runs',
    'Skill run status is running, completed, or failed.',
    'lib/db/src/schema/glyph-anthropic-skills.ts',
    ["(status=any(array['running'::text,'completed'::text,'failed'::text]))"],
    "status in ('running','completed','failed')",
    'Each supported skill run state is accepted.',
    'An unknown skill run state is rejected.',
  ),
  check(
    'glyph_anthropic_skill_runs_result_check',
    'glyph_anthropic_skill_runs',
    'Completed and failed skill runs retain only their matching result state.',
    'lib/db/src/schema/glyph-anthropic-skills.ts',
    [
      "(((status='completed'::text)and(resultisnotnull)and(failure_codeisnull))or((status='running'::text)and(resultisnull)and(failure_codeisnull))or((status='failed'::text)and(resultisnull)and(failure_codeisnotnull)))",
    ],
    "(status = 'completed' and result is not null and failure_code is null) or (status = 'running' and result is null and failure_code is null) or (status = 'failed' and result is null and failure_code is not null)",
    'Running, completed and failed runs have matching result fields.',
    'A run with status/result fields from different states is rejected.',
  ),
  ...researchCheckContracts,
  ...sequenceGroupCheckContracts,
  ...individualCheckContracts,
  ...calendarSalesforceConversionCheckContracts,
  ...salesforceCrmCheckContracts,
  ...sequenceCheckContracts,
  ...slackCheckContracts,
  ...discordCheckContracts,
  ...trackingCheckContracts,
  ...crmCheckContracts,
  ...salesforceCheckContracts,
  check(
    'glyph_attachments_library_category_check',
    'glyph_attachments',
    'Library categories are foundational or sales; ordinary mail attachments remain uncategorized.',
    'lib/db/src/schema/glyph-attachments.ts',
    [
      "((library_categoryisnull)or(library_category=any(array['foundational'::text,'sales'::text])))",
    ],
    "library_category IS NULL OR library_category IN ('foundational','sales')",
    'Both library categories and an ordinary null attachment category are accepted.',
    'An unsupported library category is rejected.',
  ),
  check(
    'glyph_attachments_library_cohort_check',
    'glyph_attachments',
    'Library cohort is null or one of the supported copy/other cohorts.',
    'lib/db/src/schema/glyph-attachments.ts',
    [
      "((library_cohortisnull)or(library_cohort=any(array['inbound_copy'::text,'outbound_copy'::text,'sequitor_copy'::text,'other'::text])))",
    ],
    "library_cohort IS NULL OR library_cohort IN ('inbound_copy','outbound_copy','sequitor_copy','other')",
    'A supported cohort and a legacy null cohort are accepted.',
    'An unsupported cohort is rejected.',
  ),
  check(
    'glyph_calendar_days_check',
    'glyph_calendar_availability',
    'Availability contains one to seven supported weekdays.',
    'lib/db/src/schema/glyph-calendar.ts',
    [
      '(((cardinality(days)>=1)and(cardinality(days)<=7))and(days<@array[1,2,3,4,5,6,7]))',
      '((cardinality(days)>=1)and(cardinality(days)<=7)and(days<@array[1,2,3,4,5,6,7]))',
    ],
    'cardinality(days) between 1 and 7 and days <@ ARRAY[1,2,3,4,5,6,7]::integer[]',
    'A valid weekday array is accepted.',
    'Weekday 0 is rejected.',
  ),
  check(
    'glyph_calendar_days_unique_check',
    'glyph_calendar_availability',
    'Availability weekday arrays contain no duplicates.',
    'lib/db/src/schema/glyph-calendar.ts',
    [
      '((cardinality(array_positions(days,1))<=1)and(cardinality(array_positions(days,2))<=1)and(cardinality(array_positions(days,3))<=1)and(cardinality(array_positions(days,4))<=1)and(cardinality(array_positions(days,5))<=1)and(cardinality(array_positions(days,6))<=1)and(cardinality(array_positions(days,7))<=1))',
    ],
    Array.from(
      { length: 7 },
      (_, index) => `cardinality(array_positions(days, ${index + 1})) <= 1`,
    ).join(' and '),
    'Each weekday appears once.',
    'A repeated weekday is rejected.',
  ),
  check(
    'glyph_calendar_hours_check',
    'glyph_calendar_availability',
    'Availability start time precedes end time.',
    'lib/db/src/schema/glyph-calendar.ts',
    ['(start_time<end_time)'],
    'start_time < end_time',
    '09:00–17:00 is accepted.',
    '17:00–09:00 is rejected.',
  ),
  check(
    'glyph_calendar_slot_check',
    'glyph_calendar_availability',
    'Meeting duration uses a supported slot length.',
    'lib/db/src/schema/glyph-calendar.ts',
    ['(slot_minutes=any(array[15,30,45,60,90,120]))'],
    'slot_minutes in (15,30,45,60,90,120)',
    'A 30-minute slot is accepted.',
    'A 10-minute slot is rejected.',
  ),
  check(
    'glyph_calendar_booking_duration_check',
    'glyph_calendar_booking_offers',
    'Booking duration is 15–240 minutes in 15-minute increments.',
    'lib/db/src/schema/glyph-calendar.ts',
    [
      '(((duration_minutes>=15)and(duration_minutes<=240))and((duration_minutes%15)=0))',
      '((duration_minutes>=15)and(duration_minutes<=240)and((duration_minutes%15)=0))',
    ],
    'duration_minutes between 15 and 240 and duration_minutes % 15 = 0',
    'A 30-minute duration is accepted.',
    'A 17-minute duration is rejected.',
  ),
  check(
    'glyph_calendar_booking_state_check',
    'glyph_calendar_booking_offers',
    'Booking state is open, booked, or revoked.',
    'lib/db/src/schema/glyph-calendar.ts',
    ["(state=any(array['open'::text,'booked'::text,'revoked'::text]))"],
    "state in ('open','booked','revoked')",
    'An open offer is accepted.',
    'An unknown state is rejected.',
  ),
  check(
    'glyph_calendar_booking_result_check',
    'glyph_calendar_booking_offers',
    'Booked offers have complete results; other states have none.',
    'lib/db/src/schema/glyph-calendar.ts',
    [
      "(((state='booked'::text)and(booked_startisnotnull)and(booked_endisnotnull)and(guest_email_hashisnotnull)and(google_event_idisnotnull)and(booked_atisnotnull))or((state<>'booked'::text)and(booked_startisnull)and(booked_endisnull)and(guest_email_hashisnull)and(google_event_idisnull)and(booked_atisnull)))",
    ],
    "(state = 'booked' and booked_start is not null and booked_end is not null and guest_email_hash is not null and google_event_id is not null and booked_at is not null) or (state <> 'booked' and booked_start is null and booked_end is null and guest_email_hash is null and google_event_id is null and booked_at is null)",
    'An open offer has no booking result.',
    'A booked offer missing result fields is rejected.',
  ),
  check(
    'glyph_calendar_booking_slots_check',
    'glyph_calendar_booking_offers',
    'Offers contain one to five slots and expire after creation.',
    'lib/db/src/schema/glyph-calendar.ts',
    [
      "((jsonb_typeof(offered_slots)='array'::text)and((jsonb_array_length(offered_slots)>=1)and(jsonb_array_length(offered_slots)<=5))and(expires_at>created_at))",
    ],
    "jsonb_typeof(offered_slots) = 'array' and jsonb_array_length(offered_slots) between 1 and 5 and expires_at > created_at",
    'One valid offered slot and future expiry are accepted.',
    'An empty slot list is rejected.',
  ),
  check(
    'glyph_calendar_booking_slots_semantics_check',
    'glyph_calendar_booking_offers',
    'Every offered interval is canonical UTC and matches the duration; a booking matches an offered interval.',
    'lib/db/src/schema/glyph-calendar.ts',
    [],
    `CASE
      WHEN jsonb_typeof(offered_slots) = 'array' THEN
        jsonb_array_length(offered_slots) between 1 and 5
        AND NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements(offered_slots) AS entries(slot)
          WHERE NOT COALESCE(
            jsonb_typeof(slot) = 'object'
            AND jsonb_typeof(slot -> 'start') = 'string'
            AND jsonb_typeof(slot -> 'end') = 'string'
            AND CASE
              WHEN (slot ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
                AND (slot ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
              THEN (slot ->> 'end')::timestamptz - (slot ->> 'start')::timestamptz = duration_minutes * interval '1 minute'
              ELSE false
            END,
            false
          )
        )
        AND (
          state <> 'booked'
          OR (
            booked_start IS NOT NULL
            AND booked_end IS NOT NULL
            AND booked_end - booked_start = duration_minutes * interval '1 minute'
            AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements(offered_slots) AS entries(slot)
              WHERE CASE
                WHEN (slot ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
                  AND (slot ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
                THEN (slot ->> 'start')::timestamptz = booked_start
                  AND (slot ->> 'end')::timestamptz = booked_end
                ELSE false
              END
            )
          )
        )
      ELSE false
    END`,
    'Each offered UTC interval matches the stored meeting duration.',
    'A wrong-length interval or unoffered booked interval is rejected.',
    // Source BETWEEN grouping and its Publish-deparsed/reparsed AND grouping.
    // The complete expressions differ only in associative AND parentheses.
    ['e4df14061a3d44a13bab3b12bbba5c2e', '6f502affd1a657f7f4e521aac643fd65'],
  ),
  check(
    'glyph_calendar_confirmations_status_check',
    'glyph_calendar_confirmations',
    'Confirmation status uses a supported delivery state.',
    'lib/db/src/schema/glyph-calendar-confirmations.ts',
    [
      "(status=any(array['pending'::text,'sending'::text,'sent'::text,'uncertain'::text]))",
    ],
    "status in ('pending','sending','sent','uncertain')",
    'Pending is accepted.',
    'An unknown status is rejected.',
  ),
  check(
    'glyph_calendar_confirmations_sent_check',
    'glyph_calendar_confirmations',
    'A sent confirmation records its Gmail message ID.',
    'lib/db/src/schema/glyph-calendar-confirmations.ts',
    ["((status<>'sent'::text)or(gmail_idisnotnull))"],
    "status <> 'sent' or gmail_id is not null",
    'A sent row with a Gmail ID is accepted.',
    'A sent row without a Gmail ID is rejected.',
  ),
  check(
    'glyph_calendar_confirmations_payload_check',
    'glyph_calendar_confirmations',
    'Unsent confirmations retain an encrypted payload.',
    'lib/db/src/schema/glyph-calendar-confirmations.ts',
    ["((status='sent'::text)or(length(encrypted_payload)>0))"],
    "status = 'sent' or length(encrypted_payload) > 0",
    'A pending row with a payload is accepted.',
    'A pending row with an empty payload is rejected.',
  ),
  check(
    'glyph_companies_name_check',
    'glyph_companies',
    'Company names contain one to 200 non-whitespace characters.',
    'lib/db/src/schema/glyph-companies.ts',
    ['((length(btrim(name))>=1)and(length(btrim(name))<=200))'],
    'length(btrim(name)) between 1 and 200',
    'A nonblank company name is accepted.',
    'A whitespace-only name is rejected.',
  ),
  check(
    'glyph_companies_domain_check',
    'glyph_companies',
    'Company domains are lowercase and 3–253 characters.',
    'lib/db/src/schema/glyph-companies.ts',
    [
      '((domain=lower(domain))and((length(domain)>=3)and(length(domain)<=253)))',
    ],
    'domain = lower(domain) and length(domain) between 3 and 253',
    'A lowercase domain is accepted.',
    'An uppercase domain is rejected.',
  ),
  check(
    'glyph_companies_social_links_check',
    'glyph_companies',
    'Social profile storage is an array of at most five entries.',
    'lib/db/src/schema/glyph-companies.ts',
    [
      "((jsonb_typeof(social_links)='array'::text)and(jsonb_array_length(social_links)<=5))",
    ],
    "jsonb_typeof(social_links) = 'array' and jsonb_array_length(social_links) <= 5",
    'An empty profile array is accepted.',
    'Six profile entries are rejected.',
  ),
  check(
    'glyph_companies_social_links_semantics_check',
    'glyph_companies',
    'Every company social profile is an object with a supported platform and a non-root HTTPS URL on that platform’s own host.',
    'lib/db/src/schema/glyph-companies.ts',
    [],
    'NOT jsonb_path_exists(social_links, \'$[*] ? (@.type() != "object" || !exists(@.platform) || @.platform.type() != "string" || !exists(@.url) || @.url.type() != "string" || !((@.platform == "linkedin" && @.url like_regex "^https://(www[.])?linkedin[.]com/[^/?#].*") || (@.platform == "x" && @.url like_regex "^https://(www[.])?(x[.]com|twitter[.]com)/[^/?#].*") || (@.platform == "facebook" && @.url like_regex "^https://(www[.])?facebook[.]com/[^/?#].*") || (@.platform == "instagram" && @.url like_regex "^https://(www[.])?instagram[.]com/[^/?#].*") || (@.platform == "youtube" && @.url like_regex "^https://(www[.])?youtube[.]com/[^/?#].*")))\')',
    'A profile URL uses an HTTPS host matching its supported platform.',
    'Missing fields, unknown platforms, mismatched hosts, non-HTTPS URLs, credentials, ports, and root-only URLs are rejected.',
    ['798eda41a9683636a7b3f08cc9bdaefb'],
  ),
  check(
    'glyph_contacts_email_canonical_check',
    'glyph_contacts',
    'Contact email is trimmed, lowercase, length-bounded, and has a basic address shape.',
    'lib/db/src/schema/glyph-contacts.ts',
    [
      "((email=lower(btrim(email)))and(length(email)<=254)and(email~'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'::text))",
      "(((email=lower(btrim(email)))and(length(email)<=254))and(email~'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'::text))",
      "(((email=lower(btrim(email)))and(length(email)<=254))and(email~'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'))",
    ],
    "email = lower(btrim(email)) and length(email) <= 254 and email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'",
    'A normalized address such as person@example.invalid is accepted.',
    'Mixed-case, whitespace, malformed, or overlong addresses are rejected.',
  ),
  check(
    'glyph_contacts_email_suffix_check',
    'glyph_contacts',
    'Contact email suffix is normalized and matches its email domain.',
    'lib/db/src/schema/glyph-contacts.ts',
    [
      "((email_suffix=lower(btrim(email_suffix)))and(length(email_suffix)<=253)and(email_suffix=split_part(email,'@'::text,2)))",
      "(((email_suffix=lower(btrim(email_suffix)))and(length(email_suffix)<=253))and(email_suffix=split_part(email,'@'::text,2)))",
      "(((email_suffix=lower(btrim(email_suffix)))and(length(email_suffix)<=253))and(email_suffix=split_part(email,'@',2)))",
    ],
    "email_suffix = lower(btrim(email_suffix)) and length(email_suffix) <= 253 and email_suffix = split_part(email, '@', 2)",
    'A normalized suffix matching the address domain is accepted.',
    'A mixed-case, blank, overlong, or mismatched suffix is rejected.',
  ),
  check(
    'glyph_messages_status_check',
    'glyph_messages',
    'Message status is draft, sending, uncertain, sent, or failed.',
    'lib/db/src/schema/glyph.ts',
    [
      "(status=any(array['draft'::text,'sending'::text,'uncertain'::text,'sent'::text,'failed'::text]))",
    ],
    "status in ('draft','sending','uncertain','sent','failed')",
    'Each supported message lifecycle state is accepted.',
    'An unknown message state is rejected.',
  ),
  check(
    'glyph_messages_sent_at_check',
    'glyph_messages',
    'Verified sent messages have a send timestamp.',
    'lib/db/src/schema/glyph.ts',
    ["((status<>'sent'::text)or(sent_atisnotnull))"],
    "status <> 'sent' or sent_at is not null",
    'A sent message with sent_at is accepted.',
    'A sent message without sent_at is rejected.',
  ),
  check(
    'glyph_message_attachments_position_check',
    'glyph_message_attachments',
    'Attachment order positions are zero or greater.',
    'lib/db/src/schema/glyph-message-attachments.ts',
    ['("position">=0)'],
    'position >= 0',
    'A zero-based attachment position is accepted.',
    'A negative attachment position is rejected.',
  ),
  check(
    'glyph_deliveries_status_check',
    'glyph_deliveries',
    'Alert delivery status is pending, sending, sent, uncertain, or suppressed.',
    'lib/db/src/schema/glyph.ts',
    [
      "(status=any(array['pending'::text,'sending'::text,'sent'::text,'uncertain'::text,'suppressed'::text]))",
    ],
    "status in ('pending','sending','sent','uncertain','suppressed')",
    'Each supported alert delivery state is accepted.',
    'An unknown delivery state is rejected.',
  ),
  check(
    'glyph_deliveries_sent_gmail_id_check',
    'glyph_deliveries',
    'Sent alert deliveries retain the confirming Gmail message ID.',
    'lib/db/src/schema/glyph.ts',
    ["((status<>'sent'::text)or(gmail_idisnotnull))"],
    "status <> 'sent' or gmail_id is not null",
    'A sent delivery with a Gmail ID is accepted.',
    'A sent delivery without a Gmail ID is rejected.',
  ),
  check(
    'glyph_tracking_budgets_kind_check',
    'glyph_tracking_budgets',
    'Tracking budget kind is open, click, or reconcile.',
    'lib/db/src/schema/glyph.ts',
    ["(kind=any(array['open'::text,'click'::text,'reconcile'::text]))"],
    "kind in ('open','click','reconcile')",
    'An open budget is accepted.',
    'An unknown budget kind is rejected.',
  ),
  check(
    'glyph_tracking_budgets_counts_check',
    'glyph_tracking_budgets',
    'Window and day counters are positive.',
    'lib/db/src/schema/glyph.ts',
    ['((window_count>=1)and(day_count>=1))'],
    'window_count >= 1 and day_count >= 1',
    'Positive counters are accepted.',
    'A zero counter is rejected.',
  ),
];

function primaryKey(
  name: string,
  table: string,
  columns: readonly string[],
): DatabasePrimaryKeyContract {
  return { name, table, columns };
}

export const databasePrimaryKeyContracts: readonly DatabasePrimaryKeyContract[] =
  [
    ...sequenceGroupPrimaryKeyContracts,
    ...researchPrimaryKeyContracts,
    ...individualPrimaryKeyContracts,
    ...sequencePrimaryKeyContracts,
    ...slackPrimaryKeyContracts,
    ...discordPrimaryKeyContracts,
    ...trackingPrimaryKeyContracts,
    ...nativeSyncPrimaryKeyContracts,
    ...crmPrimaryKeyContracts,
    ...salesforcePrimaryKeyContracts,
    ...salesforceCrmPrimaryKeyContracts,
    primaryKey(
      'glyph_anthropic_skill_runs_pkey',
      'glyph_anthropic_skill_runs',
      ['id'],
    ),
    primaryKey('glyph_attachments_pkey', 'glyph_attachments', ['id']),
    primaryKey(
      'glyph_calendar_availability_pkey',
      'glyph_calendar_availability',
      ['owner_id'],
    ),
    primaryKey(
      'glyph_calendar_booking_offers_pkey',
      'glyph_calendar_booking_offers',
      ['id'],
    ),
    primaryKey(
      'glyph_calendar_confirmations_pkey',
      'glyph_calendar_confirmations',
      ['offer_id'],
    ),
    primaryKey(
      'glyph_calendar_salesforce_conversions_pkey',
      'glyph_calendar_salesforce_conversions',
      ['offer_id'],
    ),
    primaryKey('glyph_companies_owner_id_domain_pk', 'glyph_companies', [
      'owner_id',
      'domain',
    ]),
    primaryKey('glyph_contacts_pkey', 'glyph_contacts', ['id']),
    primaryKey('glyph_deliveries_pkey', 'glyph_deliveries', ['id']),
    primaryKey('glyph_events_pkey', 'glyph_events', ['id']),
    primaryKey('glyph_gmail_connections_pkey', 'glyph_gmail_connections', [
      'owner_id',
    ]),
    primaryKey('glyph_gmail_oauth_states_pkey', 'glyph_gmail_oauth_states', [
      'state_hash',
    ]),
    primaryKey('glyph_label_imports_pkey', 'glyph_label_imports', ['owner_id']),
    primaryKey('glyph_links_pkey', 'glyph_links', ['id']),
    primaryKey('glyph_message_attachments_pkey', 'glyph_message_attachments', [
      'owner_id',
      'message_id',
      'attachment_id',
    ]),
    primaryKey('glyph_message_threads_pkey', 'glyph_message_threads', [
      'message_id',
    ]),
    primaryKey('glyph_messages_pkey', 'glyph_messages', ['id']),
    primaryKey('glyph_mcp_clients_pkey', 'glyph_mcp_clients', ['client_id']),
    primaryKey(
      'glyph_mcp_authorization_codes_pkey',
      'glyph_mcp_authorization_codes',
      ['code_hash'],
    ),
    primaryKey('glyph_mcp_tokens_pkey', 'glyph_mcp_tokens', ['id']),
    primaryKey('glyph_settings_pkey', 'glyph_settings', ['owner_id']),
    primaryKey('glyph_system_events_pkey', 'glyph_system_events', ['id']),
    primaryKey(
      'glyph_tracking_budgets_message_id_kind_pk',
      'glyph_tracking_budgets',
      ['message_id', 'kind'],
    ),
  ];

function index(
  name: string,
  table: string,
  columns: readonly string[],
  options: {
    accessMethod?: DatabaseIndexContract['accessMethod'];
    unique?: boolean;
    uniqueConstraint?: boolean;
    predicateExpressions?: readonly string[];
  } = {},
): DatabaseIndexContract {
  return {
    name,
    table,
    columns,
    accessMethod: options.accessMethod ?? 'btree',
    unique: options.unique ?? false,
    uniqueConstraint: options.uniqueConstraint ?? false,
    predicateExpressions: options.predicateExpressions ?? [],
  };
}

// Names are diagnostic labels only. Readiness matches the index's table,
// ordered key columns, access method, uniqueness and predicate semantics.
export const databaseIndexContracts: readonly DatabaseIndexContract[] = [
  ...sequenceGroupIndexContracts,
  ...researchIndexContracts,
  ...individualIndexContracts,
  ...sequenceIndexContracts,
  ...slackIndexContracts,
  ...discordIndexContracts,
  ...trackingIndexContracts,
  ...salesforceIndexContracts,
  ...salesforceCrmIndexContracts,
  index(
    'glyph_anthropic_skill_runs_owner_created_idx',
    'glyph_anthropic_skill_runs',
    ['owner_id', 'created_at'],
  ),
  index(
    'glyph_anthropic_skill_runs_owner_started_idx',
    'glyph_anthropic_skill_runs',
    ['owner_id', 'started_at'],
  ),
  index(
    'glyph_attachments_owner_id_unique',
    'glyph_attachments',
    ['owner_id', 'id'],
    { unique: true, uniqueConstraint: true },
  ),
  index('glyph_attachments_owner_idx', 'glyph_attachments', [
    'owner_id',
    'created_at',
  ]),
  index(
    'glyph_calendar_booking_owner_state_idx',
    'glyph_calendar_booking_offers',
    ['owner_id', 'state', 'expires_at'],
  ),
  index(
    'glyph_calendar_booking_owner_time_idx',
    'glyph_calendar_booking_offers',
    ['owner_id', 'booked_start', 'booked_end'],
  ),
  index(
    'glyph_calendar_booking_token_hash_idx',
    'glyph_calendar_booking_offers',
    ['token_hash'],
    { unique: true },
  ),
  index(
    'glyph_calendar_confirmations_status_idx',
    'glyph_calendar_confirmations',
    ['status', 'updated_at'],
  ),
  index(
    'glyph_calendar_salesforce_conversions_due_idx',
    'glyph_calendar_salesforce_conversions',
    ['status', 'next_at', 'offer_id'],
  ),
  index(
    'glyph_contacts_owner_email_idx',
    'glyph_contacts',
    ['owner_id', 'email'],
    {
      unique: true,
    },
  ),
  index('glyph_contacts_owner_name_idx', 'glyph_contacts', [
    'owner_id',
    'last_name',
    'id',
  ]),
  index(
    'glyph_deliveries_rfc_message_id_unique',
    'glyph_deliveries',
    ['rfc_message_id'],
    { unique: true },
  ),
  index('glyph_delivery_owner_idx', 'glyph_deliveries', [
    'owner_id',
    'updated_at',
  ]),
  index(
    'glyph_delivery_signal_idx',
    'glyph_deliveries',
    ['message_id', 'type'],
    {
      unique: true,
    },
  ),
  index('glyph_delivery_status_idx', 'glyph_deliveries', [
    'status',
    'updated_at',
  ]),
  index('glyph_events_fingerprint_unique', 'glyph_events', ['fingerprint'], {
    unique: true,
  }),
  index(
    'glyph_events_message_id_id_unique',
    'glyph_events',
    ['message_id', 'id'],
    { unique: true },
  ),
  index('glyph_events_message_idx', 'glyph_events', [
    'message_id',
    'occurred_at',
    'id',
  ]),
  index('glyph_events_time_idx', 'glyph_events', ['occurred_at', 'id']),
  index('glyph_events_type_time_idx', 'glyph_events', ['type', 'occurred_at']),
  index(
    'glyph_gmail_connections_email_idx',
    'glyph_gmail_connections',
    ['email'],
    {
      unique: true,
    },
  ),
  index('glyph_gmail_oauth_states_expiry_idx', 'glyph_gmail_oauth_states', [
    'expires_at',
  ]),
  index('glyph_links_token_unique', 'glyph_links', ['token'], { unique: true }),
  index(
    'glyph_message_attachments_active_position_unique',
    'glyph_message_attachments',
    ['owner_id', 'message_id', 'position'],
    {
      unique: true,
      predicateExpressions: ['(retired_atisnull)'],
    },
  ),
  index('glyph_threads_conversation_idx', 'glyph_message_threads', [
    'conversation_id',
    'message_id',
  ]),
  index(
    'glyph_threads_references_idx',
    'glyph_message_threads',
    ['reference_ids'],
    { accessMethod: 'gin' },
  ),
  index('glyph_messages_attachments_idx', 'glyph_messages', ['attachments'], {
    accessMethod: 'gin',
  }),
  index(
    'glyph_messages_owner_id_unique',
    'glyph_messages',
    ['owner_id', 'id'],
    {
      unique: true,
      uniqueConstraint: true,
    },
  ),
  index('glyph_messages_owner_idx', 'glyph_messages', [
    'owner_id',
    'created_at',
    'id',
  ]),
  index(
    'glyph_messages_pixel_token_unique',
    'glyph_messages',
    ['pixel_token'],
    {
      unique: true,
    },
  ),
  index(
    'glyph_mcp_tokens_access_hash_unique',
    'glyph_mcp_tokens',
    ['access_token_hash'],
    { unique: true },
  ),
  index(
    'glyph_mcp_authorization_codes_consent_unique',
    'glyph_mcp_authorization_codes',
    ['consent_id'],
    { unique: true },
  ),
  index(
    'glyph_mcp_tokens_refresh_hash_unique',
    'glyph_mcp_tokens',
    ['refresh_token_hash'],
    { unique: true },
  ),
  index('glyph_mcp_tokens_owner_created_idx', 'glyph_mcp_tokens', [
    'owner_id',
    'created_at',
  ]),
  index(
    'glyph_native_compose_idx',
    'glyph_messages',
    ['owner_id', 'native_compose_key'],
    { unique: true },
  ),
  index(
    'glyph_system_events_session_idx',
    'glyph_system_events',
    ['owner_id', 'event_type', 'session_fingerprint'],
    { unique: true },
  ),
  index('glyph_system_events_type_time_idx', 'glyph_system_events', [
    'event_type',
    'occurred_at',
  ]),
];

function reference(
  name: string,
  table: string,
  columns: readonly string[],
  referencedTable: string,
  referencedColumns: readonly string[],
  meaning: string,
  positiveCase: string,
  negativeCase: string,
  options: {
    rolloutStatus?: DatabaseReferenceContract['rolloutStatus'];
    onDelete?: DatabaseReferenceContract['onDelete'];
    source?: string;
    deferrable?: boolean;
  } = {},
): DatabaseReferenceContract {
  const child =
    table === 'glyph_deliveries'
      ? 'd'
      : table === 'glyph_message_attachments'
        ? 'ma'
        : 'child';
  const parent =
    referencedTable === 'glyph_messages'
      ? 'm'
      : referencedTable === 'glyph_events'
        ? 'e'
        : 'a';
  const joins = columns
    .map(
      (column, index) =>
        `${child}.${column} = ${parent}.${referencedColumns[index]}`,
    )
    .join(' AND ');
  return {
    rolloutStatus: options.rolloutStatus ?? 'awaiting-support-key-publication',
    name,
    table,
    columns,
    referencedTable,
    referencedColumns,
    onDelete: options.onDelete ?? 'cascade',
    onUpdate: 'no action',
    matchType: 'simple',
    deferrable: options.deferrable ?? false,
    enforcementOwner:
      columns.length > 1
        ? 'PostgreSQL composite foreign key'
        : 'PostgreSQL foreign key',
    meaning,
    source: options.source ?? 'docs/database-integrity-contract.md',
    positiveCase,
    negativeCase,
    preflightSql: `SELECT count(*)::bigint AS violations FROM ${table} ${child} LEFT JOIN ${referencedTable} ${parent} ON ${joins} WHERE ${parent}.id IS NULL`,
  };
}

// Active references are required by readiness. The two delivery composite
// references remain staged specifications, exercised only in fixture rehearsals.
export const databaseReferenceContracts: readonly DatabaseReferenceContract[] =
  [
    ...sequenceGroupReferenceContracts,
    ...individualReferenceContracts,
    ...sequenceReferenceContracts,
    ...slackReferenceContracts,
    ...discordReferenceContracts,
    ...trackingReferenceContracts,
    ...crmReferenceContracts,
    ...salesforceReferenceContracts,
    reference(
      'glyph_calendar_confirmations_offer_fk',
      'glyph_calendar_confirmations',
      ['offer_id'],
      'glyph_calendar_booking_offers',
      ['id'],
      'A confirmation belongs to one booking offer.',
      'A confirmation with an existing offer is accepted.',
      'A confirmation with no offer is rejected.',
      {
        rolloutStatus: 'active',
        onDelete: 'no action',
        source: 'lib/db/src/schema/glyph-calendar-confirmations.ts',
      },
    ),
    reference(
      'glyph_calendar_salesforce_conversions_offer_fk',
      'glyph_calendar_salesforce_conversions',
      ['offer_id'],
      'glyph_calendar_booking_offers',
      ['id'],
      'A Salesforce conversion belongs to one confirmed booking offer.',
      'A conversion with an existing offer is accepted.',
      'A conversion with no offer is rejected.',
      {
        rolloutStatus: 'active',
        onDelete: 'no action',
        source: 'lib/db/src/schema/glyph-calendar-salesforce-conversions.ts',
      },
    ),
    reference(
      'glyph_deliveries_owner_message_fk',
      'glyph_deliveries',
      ['owner_id', 'message_id'],
      'glyph_messages',
      ['owner_id', 'id'],
      'A delivery owner must own its referenced message.',
      'A delivery with the message owner and message ID is accepted.',
      'A delivery with another owner and the same message ID is rejected.',
    ),
    reference(
      'glyph_deliveries_message_event_fk',
      'glyph_deliveries',
      ['message_id', 'event_id'],
      'glyph_events',
      ['message_id', 'id'],
      'A delivery event must belong to the delivery message.',
      'A delivery referencing an event on its message is accepted.',
      'A delivery referencing a real event from another message is rejected.',
    ),
    reference(
      'glyph_deliveries_message_fk',
      'glyph_deliveries',
      ['message_id'],
      'glyph_messages',
      ['id'],
      'Every delivery references an existing message.',
      'A delivery with an existing message is accepted.',
      'A delivery with a missing message is rejected.',
      { rolloutStatus: 'active' },
    ),
    reference(
      'glyph_deliveries_event_fk',
      'glyph_deliveries',
      ['event_id'],
      'glyph_events',
      ['id'],
      'Every delivery references an existing event.',
      'A delivery with an existing event is accepted.',
      'A delivery with a missing event is rejected.',
      { rolloutStatus: 'active' },
    ),
    reference(
      'glyph_events_message_fk',
      'glyph_events',
      ['message_id'],
      'glyph_messages',
      ['id'],
      'Every engagement event references an existing message.',
      'An event with an existing message is accepted.',
      'An event with a missing message is rejected.',
      { rolloutStatus: 'active' },
    ),
    reference(
      'glyph_links_message_fk',
      'glyph_links',
      ['message_id'],
      'glyph_messages',
      ['id'],
      'Every tracked link references an existing message.',
      'A link with an existing message is accepted.',
      'A link with a missing message is rejected.',
      { rolloutStatus: 'active' },
    ),
    reference(
      'glyph_message_attachments_owner_message_fk',
      'glyph_message_attachments',
      ['owner_id', 'message_id'],
      'glyph_messages',
      ['owner_id', 'id'],
      'An attachment association must reference a message owned by the same account.',
      'An association with the message owner and ID is accepted.',
      'An association with another owner and the same message ID is rejected.',
      {
        rolloutStatus: 'awaiting-support-key-publication',
        onDelete: 'no action',
        source: 'lib/db/src/schema/glyph-message-attachments.ts',
      },
    ),
    reference(
      'glyph_message_attachments_owner_attachment_fk',
      'glyph_message_attachments',
      ['owner_id', 'attachment_id'],
      'glyph_attachments',
      ['owner_id', 'id'],
      'An attachment association must reference an attachment owned by the same account.',
      'An association with the attachment owner and ID is accepted.',
      'An association with another owner and the same attachment ID is rejected.',
      {
        rolloutStatus: 'awaiting-support-key-publication',
        onDelete: 'no action',
        source: 'lib/db/src/schema/glyph-message-attachments.ts',
      },
    ),
    reference(
      'glyph_message_threads_message_fk',
      'glyph_message_threads',
      ['message_id'],
      'glyph_messages',
      ['id'],
      'Every conversation thread row references an existing message.',
      'A thread row with an existing message is accepted.',
      'A thread row with a missing message is rejected.',
      {
        rolloutStatus: 'active',
        onDelete: 'no action',
        source: 'lib/db/src/schema/conversations.ts',
      },
    ),
    reference(
      'glyph_tracking_budgets_message_fk',
      'glyph_tracking_budgets',
      ['message_id'],
      'glyph_messages',
      ['id'],
      'Every tracking budget references an existing message.',
      'A budget with an existing message is accepted.',
      'A budget with a missing message is rejected.',
      { rolloutStatus: 'active' },
    ),
  ];
