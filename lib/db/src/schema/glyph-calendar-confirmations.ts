import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { glyphCalendarBookingOffers } from './glyph-calendar';

/** One retained, encrypted confirmation delivery per booking. */
export const glyphCalendarConfirmations = pgTable(
  'glyph_calendar_confirmations',
  {
    offerId: text('offer_id')
      .primaryKey()
      .references(() => glyphCalendarBookingOffers.id, {
        onDelete: 'no action',
      }),
    status: text('status').notNull().default('pending'),
    encryptedPayload: text('encrypted_payload').notNull(),
    gmailId: text('gmail_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('glyph_calendar_confirmations_status_idx').on(
      table.status,
      table.updatedAt,
    ),
    check(
      'glyph_calendar_confirmations_status_check',
      sql`${table.status} in ('pending', 'sending', 'sent', 'uncertain')`,
    ),
    check(
      'glyph_calendar_confirmations_sent_check',
      sql`${table.status} <> 'sent' or ${table.gmailId} is not null`,
    ),
    check(
      'glyph_calendar_confirmations_payload_check',
      sql`${table.status} = 'sent' or length(${table.encryptedPayload}) > 0`,
    ),
  ],
);
