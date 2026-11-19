import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { glyphEvents } from './glyph';

export const glyphSlackSettings = pgTable('glyph_slack_settings', {
  ownerId: text('owner_id').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  enabledSince: timestamp('enabled_since', { withTimezone: true }).notNull(),
  consentId: text('consent_id').notNull(),
  teamId: text('team_id').notNull(),
  channelId: text('channel_id').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Owner is deliberately derived through event -> message, never copied from a
// second independently writable owner/message pointer.
export const glyphSlackDeliveries = pgTable(
  'glyph_slack_deliveries',
  {
    eventId: text('event_id')
      .primaryKey()
      .references(() => glyphEvents.id),
    consentId: text('consent_id').notNull(),
    teamId: text('team_id').notNull(),
    channelId: text('channel_id').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    slackTs: text('slack_ts'),
    errorCode: text('error_code'),
  },
  (t) => [
    index('glyph_slack_deliveries_due_idx').on(t.status, t.nextAt, t.eventId),
    check(
      'glyph_slack_deliveries_status_check',
      sql`${t.status} IN ('pending','sending','sent','uncertain','suppressed','blocked')`,
    ),
    check(
      'glyph_slack_deliveries_attempts_check',
      sql`${t.attempts} BETWEEN 0 AND 8`,
    ),
    check(
      'glyph_slack_deliveries_sent_check',
      sql`${t.status} <> 'sent' OR (${t.slackTs} IS NOT NULL AND ${t.attempts} > 0)`,
    ),
    check(
      'glyph_slack_deliveries_claim_check',
      sql`${t.status} NOT IN ('sending','uncertain') OR ${t.attempts} > 0`,
    ),
  ],
);
export type SlackSettings = typeof glyphSlackSettings.$inferSelect;
export type SlackDelivery = typeof glyphSlackDeliveries.$inferSelect;
