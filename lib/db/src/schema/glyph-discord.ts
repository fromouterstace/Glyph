import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { glyphEvents } from './glyph';

export const glyphDiscordDeliveries = pgTable(
  'glyph_discord_deliveries',
  {
    eventId: text('event_id')
      .primaryKey()
      .references(() => glyphEvents.id),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    errorCode: text('error_code'),
  },
  (t) => [
    index('glyph_discord_deliveries_due_idx').on(t.status, t.nextAt, t.eventId),
    check(
      'glyph_discord_deliveries_status_check',
      sql`${t.status} IN ('pending','sending','sent','uncertain','suppressed','blocked')`,
    ),
    check(
      'glyph_discord_deliveries_attempts_check',
      sql`${t.attempts} BETWEEN 0 AND 3`,
    ),
    check(
      'glyph_discord_deliveries_claim_check',
      sql`${t.status} NOT IN ('sending','uncertain','sent') OR ${t.attempts} > 0`,
    ),
  ],
);

export type DiscordDelivery = typeof glyphDiscordDeliveries.$inferSelect;
