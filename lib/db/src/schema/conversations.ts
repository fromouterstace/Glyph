import { sql } from 'drizzle-orm';
import { pgTable, text, boolean, index, foreignKey } from 'drizzle-orm/pg-core';
import { glyphMessages } from './glyph';

/** Evidence from the owner's mailbox, never from client-supplied grouping IDs. */
export const glyphMessageThreads = pgTable(
  'glyph_message_threads',
  {
    messageId: text('message_id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    conversationId: text('conversation_id').notNull(),
    referenceIds: text('reference_ids')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    senderEmail: text('sender_email').notNull().default(''),
    headersChecked: boolean('headers_checked').notNull().default(false),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.messageId],
      foreignColumns: [glyphMessages.ownerId, glyphMessages.id],
    }),
    index('glyph_threads_owner_conversation_idx').on(
      t.ownerId,
      t.conversationId,
    ),
    index('glyph_threads_references_idx').using('gin', t.referenceIds),
  ],
);
