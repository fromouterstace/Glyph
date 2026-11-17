import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Preserve this existing production table in schema diffs. This declaration
// introduces no token issuance, public route or new permission to read files.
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
  (t) => [
    index('glyph_read_access_owner_idx').on(t.ownerId, t.createdAt),
    uniqueIndex('glyph_read_access_token_idx').on(t.tokenHash),
  ],
);
