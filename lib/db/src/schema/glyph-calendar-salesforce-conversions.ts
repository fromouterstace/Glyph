import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { glyphCalendarBookingOffers } from './glyph-calendar';

/**
 * Durable, encrypted Salesforce Lead-conversion work created with a booking.
 * Salesforce's converted Lead state is the remote idempotency marker.
 */
export const glyphCalendarSalesforceConversions = pgTable(
  'glyph_calendar_salesforce_conversions',
  {
    offerId: text('offer_id')
      .primaryKey()
      .references(() => glyphCalendarBookingOffers.id, {
        onDelete: 'no action',
      }),
    status: text('status').notNull().default('queued'),
    encryptedPayload: text('encrypted_payload').notNull(),
    organizationId: text('organization_id'),
    userId: text('user_id'),
    opportunityId: text('opportunity_id'),
    errorCode: text('error_code'),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    leaseToken: text('lease_token'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'glyph_calendar_salesforce_conversions_status_check',
      sql`${table.status} in ('queued', 'processing', 'retry', 'converted', 'already_converted', 'no_match', 'ambiguous', 'blocked')`,
    ),
    check(
      'glyph_calendar_salesforce_conversions_lease_check',
      sql`(${table.status} = 'processing' and ${table.leaseToken} is not null and ${table.leaseUntil} is not null) or (${table.status} <> 'processing' and ${table.leaseToken} is null and ${table.leaseUntil} is null)`,
    ),
    check(
      'glyph_calendar_salesforce_conversions_identity_check',
      sql`(${table.organizationId} is null and ${table.userId} is null) or (${table.organizationId} is not null and ${table.userId} is not null)`,
    ),
    check(
      'glyph_calendar_salesforce_conversions_payload_check',
      sql`(${table.status} in ('queued', 'processing', 'retry') and length(${table.encryptedPayload}) > 0) or (${table.status} in ('converted', 'already_converted', 'no_match', 'ambiguous', 'blocked') and ${table.encryptedPayload} = '')`,
    ),
    check(
      'glyph_calendar_salesforce_conversions_opportunity_check',
      sql`${table.status} <> 'converted' or ${table.opportunityId} is not null`,
    ),
    index('glyph_calendar_salesforce_conversions_due_idx').on(
      table.status,
      table.nextAt,
      table.offerId,
    ),
  ],
);
