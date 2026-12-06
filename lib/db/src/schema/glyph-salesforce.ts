import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { glyphEvents, glyphMessages } from './glyph';

export const glyphSalesforceSettings = pgTable('glyph_salesforce_settings', {
  ownerId: text('owner_id').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  enabledSince: timestamp('enabled_since', { withTimezone: true }).notNull(),
  consentId: text('consent_id').notNull(),
  organizationId: text('organization_id').notNull(),
  userId: text('user_id').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const glyphSalesforceCalendarClickSettings = pgTable(
  'glyph_salesforce_calendar_click_settings',
  {
    ownerId: text('owner_id').primaryKey(),
    enabled: boolean('enabled').notNull().default(false),
    url: text('url').notNull().default(''),
    enabledSince: timestamp('enabled_since', { withTimezone: true }),
    consentId: text('consent_id'),
    organizationId: text('organization_id'),
    userId: text('user_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      'glyph_salesforce_calendar_click_settings_consent_check',
      sql`${t.enabled} = false OR (${t.enabledSince} IS NOT NULL AND ${t.consentId} IS NOT NULL AND ${t.organizationId} IS NOT NULL AND ${t.userId} IS NOT NULL AND ${t.url} <> '')`,
    ),
  ],
);

export const glyphSalesforceCalendarClickDeliveries = pgTable(
  'glyph_salesforce_calendar_click_deliveries',
  {
    messageId: text('message_id')
      .primaryKey()
      .references(() => glyphMessages.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => glyphEvents.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').notNull(),
    consentId: text('consent_id').notNull(),
    emailConsentAt: timestamp('email_consent_at', {
      withTimezone: true,
    }).notNull(),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    leadId: text('lead_id'),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    errorCode: text('error_code'),
    nextAt: timestamp('next_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('glyph_salesforce_calendar_click_event_idx').on(t.eventId),
    index('glyph_salesforce_calendar_click_due_idx').on(
      t.status,
      t.nextAt,
      t.messageId,
    ),
    check(
      'glyph_salesforce_calendar_click_deliveries_status_check',
      sql`${t.status} IN ('pending','sending','sent','uncertain','suppressed','blocked','unmatched')`,
    ),
    check(
      'glyph_salesforce_calendar_click_deliveries_attempts_check',
      sql`${t.attempts} BETWEEN 0 AND 8`,
    ),
    check(
      'glyph_salesforce_calendar_click_deliveries_claim_check',
      sql`${t.status} NOT IN ('sending','sent','uncertain') OR ${t.attempts} > 0`,
    ),
    check(
      'glyph_salesforce_calendar_click_deliveries_sent_lead_check',
      sql`${t.status} <> 'sent' OR ${t.leadId} IS NOT NULL`,
    ),
  ],
);
export const glyphSalesforceDeliveries = pgTable(
  'glyph_salesforce_deliveries',
  {
    eventId: text('event_id')
      .primaryKey()
      .references(() => glyphEvents.id),
    consentId: text('consent_id').notNull(),
    organizationId: text('organization_id').notNull(),
    userId: text('user_id').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    targets: jsonb('targets').$type<Array<{
      whoId: string;
      whatId: string | null;
      taskId?: string;
    }> | null>(),
    errorCode: text('error_code'),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('glyph_salesforce_deliveries_due_idx').on(
      t.status,
      t.nextAt,
      t.eventId,
    ),
    check(
      'glyph_salesforce_deliveries_status_check',
      sql`${t.status} IN ('pending','sending','sent','uncertain','suppressed','blocked','unmatched')`,
    ),
    check(
      'glyph_salesforce_deliveries_attempts_check',
      sql`${t.attempts} BETWEEN 0 AND 8`,
    ),
    check(
      'glyph_salesforce_deliveries_claim_check',
      sql`${t.status} NOT IN ('sending','sent','uncertain') OR ${t.attempts} > 0`,
    ),
  ],
);
export type SalesforceDelivery = typeof glyphSalesforceDeliveries.$inferSelect;
export type SalesforceSettings = typeof glyphSalesforceSettings.$inferSelect;
export type SalesforceCalendarClickSettings =
  typeof glyphSalesforceCalendarClickSettings.$inferSelect;
export type SalesforceCalendarClickDelivery =
  typeof glyphSalesforceCalendarClickDeliveries.$inferSelect;
