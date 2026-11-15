import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { glyphAttachments } from './glyph-attachments';
import { glyphMessages } from './glyph';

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
    foreignKey({
      name: 'glyph_message_attachments_owner_message_fk',
      columns: [t.ownerId, t.messageId],
      foreignColumns: [glyphMessages.ownerId, glyphMessages.id],
    }),
    foreignKey({
      name: 'glyph_message_attachments_owner_attachment_fk',
      columns: [t.ownerId, t.attachmentId],
      foreignColumns: [glyphAttachments.ownerId, glyphAttachments.id],
    }),
    uniqueIndex('glyph_message_attachments_active_position_unique')
      .on(t.ownerId, t.messageId, t.position)
      .where(sql`${t.retiredAt} IS NULL`),
    check('glyph_message_attachments_position_check', sql`${t.position} >= 0`),
  ],
);
