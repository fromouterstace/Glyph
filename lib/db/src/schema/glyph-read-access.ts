import {
  pgTable,
  text,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// High-entropy bearer credentials are displayed once. Only their SHA-256 digest
// is retained; revocation is an update, never a physical deletion.
export const glyphReadAccess = pgTable(
  'glyph_read_access',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    label: text('label').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('glyph_read_access_token_idx').on(table.tokenHash),
    index('glyph_read_access_owner_idx').on(table.ownerId, table.createdAt),
  ],
);
