import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  date,
  primaryKey,
  check,
  index,
} from 'drizzle-orm/pg-core';

/** Read-only source mirror: never replaces owner-authored Glyph contacts/stages. */
export const glyphSalesforceCrmRecords = pgTable(
  'glyph_salesforce_crm_records',
  {
    organizationId: text('organization_id').notNull(),
    objectType: text('object_type').notNull(),
    salesforceId: text('salesforce_id').notNull(),
    name: text('name').notNull(),
    email: text('email'),
    company: text('company'),
    title: text('title'),
    phone: text('phone'),
    companyName: text('company_name'),
    website: text('website').notNull().default(''),
    socialLinks: jsonb('social_links')
      .$type<{ platform: string; url: string }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    companyKey: text('company_key'),
    companyDomain: text('company_domain'),
    stage: text('stage'),
    amount: text('amount'),
    currency: text('currency'),
    closeDate: date('close_date', { mode: 'string' }),
    converted: boolean('converted'),
    optedOut: boolean('opted_out'),
    modifiedAt: text('modified_at'),
    syncedAt: timestamp('synced_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    runId: text('run_id').notNull(),
    available: boolean('available').notNull().default(true),
  },
  (t) => [
    primaryKey({
      name: 'glyph_salesforce_crm_records_pk',
      columns: [t.organizationId, t.objectType, t.salesforceId],
    }),
    check(
      'glyph_salesforce_crm_object_check',
      sql`${t.objectType} in ('Lead','Opportunity')`,
    ),
    index('glyph_salesforce_crm_directory_idx').on(
      t.organizationId,
      t.objectType,
      t.available,
      t.name,
      t.salesforceId,
    ),
    index('glyph_salesforce_crm_company_idx').on(
      t.organizationId,
      t.available,
      t.companyKey,
      t.salesforceId,
    ),
    check(
      'glyph_salesforce_crm_company_key_check',
      sql`${t.companyKey} IS NULL OR (
        ${t.companyKey} = lower(${t.companyKey}) AND
        ${t.companyKey} ~ '^(sf-[a-f0-9]{32}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:[.][a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)$'
      )`,
    ),
    check(
      'glyph_salesforce_crm_company_domain_check',
      sql`${t.companyDomain} IS NULL OR (
        ${t.companyDomain} = lower(${t.companyDomain}) AND
        ${t.companyDomain} = ${t.companyKey} AND
        ${t.companyDomain} ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:[.][a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$'
      )`,
    ),
    check(
      'glyph_salesforce_crm_social_links_check',
      sql`jsonb_typeof(${t.socialLinks}) = 'array' AND jsonb_array_length(${t.socialLinks}) <= 5`,
    ),
    check(
      'glyph_salesforce_crm_social_links_semantics_check',
      sql`NOT jsonb_path_exists(
        ${t.socialLinks},
        '$[*] ? (
          @.type() != "object" ||
          !exists(@.platform) ||
          @.platform.type() != "string" ||
          !exists(@.url) ||
          @.url.type() != "string" ||
          !(
            (@.platform == "linkedin" && @.url like_regex "^https://(www[.])?linkedin[.]com/[^/?#].*") ||
            (@.platform == "x" && @.url like_regex "^https://(www[.])?(x[.]com|twitter[.]com)/[^/?#].*") ||
            (@.platform == "facebook" && @.url like_regex "^https://(www[.])?facebook[.]com/[^/?#].*") ||
            (@.platform == "instagram" && @.url like_regex "^https://(www[.])?instagram[.]com/[^/?#].*") ||
            (@.platform == "youtube" && @.url like_regex "^https://(www[.])?youtube[.]com/[^/?#].*")
          )
        )'
      )`,
    ),
  ],
);

/** Global connector import checkpoints. Leases prevent overlapping replicas. */
export const glyphSalesforceCrmSync = pgTable(
  'glyph_salesforce_crm_sync',
  {
    objectType: text('object_type').primaryKey(),
    organizationId: text('organization_id'),
    userId: text('user_id'),
    runId: text('run_id'),
    cursor: text('cursor'),
    fields: text('fields')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    omittedFields: text('omitted_fields')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    seenCursors: text('seen_cursors')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    processed: integer('processed').notNull().default(0),
    expected: integer('expected'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    leaseToken: text('lease_token'),
    errorCode: text('error_code'),
  },
  (t) => [
    check(
      'glyph_salesforce_crm_sync_object_check',
      sql`${t.objectType} in ('Lead','Opportunity')`,
    ),
    check(
      'glyph_salesforce_crm_sync_progress_check',
      sql`${t.processed} >= 0 and (${t.expected} is null or ${t.expected} >= 0)`,
    ),
  ],
);
