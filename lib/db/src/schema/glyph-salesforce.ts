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
} from 'drizzle-orm/pg-core';
import { glyphEvents } from './glyph';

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
