import { date, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const glyphNativeSyncStates = pgTable(
  'glyph_native_sync_states',
  {
    ownerId: text('owner_id').primaryKey(),
    mailboxIdentityHash: text('mailbox_identity_hash').notNull(),
    queryAfter: date('query_after', { mode: 'string' }).notNull(),
    pageToken: text('page_token'),
    leaseToken: text('lease_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);
