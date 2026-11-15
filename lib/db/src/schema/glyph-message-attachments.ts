import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const glyphMessageAttachments = pgTable(
  'glyph_message_attachments',
  {
    ownerId: text('owner_id').notNull(),
    messageId: text('message_id').notNull(),
    attachmentId: text('attachment_id').notNull(),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({
      name: 'glyph_message_attachments_pkey',
      columns: [t.ownerId, t.messageId, t.attachmentId],
    }),
    // Stage one: publish explicit parent UNIQUE constraints first. Restore the
    // two composite owner FKs only after their production keys are verified.
    // Application ownership checks remain mandatory during this interval.
    uniqueIndex('glyph_message_attachments_active_position_unique')
      .on(t.ownerId, t.messageId, t.position)
      .where(sql`${t.retiredAt} IS NULL`),
    check('glyph_message_attachments_position_check', sql`${t.position} >= 0`),
  ],
);
