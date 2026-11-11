import { sql } from 'drizzle-orm';
import { pgTable, text, boolean, index, foreignKey } from 'drizzle-orm/pg-core';
import { glyphMessages } from './glyph';

/** Ownership is inherited from the referenced message, never duplicated here. */
export const glyphMessageThreads = pgTable(
  'glyph_message_threads',
  {
    messageId: text('message_id').primaryKey(),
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
      name: 'glyph_threads_message_fk',
      columns: [t.messageId],
      foreignColumns: [glyphMessages.id],
    }),
    index('glyph_threads_conversation_idx').on(t.conversationId, t.messageId),
    index('glyph_threads_references_idx').using('gin', t.referenceIds),
  ],
);
