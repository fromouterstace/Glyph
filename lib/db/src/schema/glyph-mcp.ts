import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const glyphMcpClients = pgTable('glyph_mcp_clients', {
  clientId: text('client_id').primaryKey(),
  clientName: text('client_name').notNull(),
  redirectUris: text('redirect_uris').array().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const glyphMcpAuthorizationCodes = pgTable(
  'glyph_mcp_authorization_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    consentId: text('consent_id').notNull(),
    clientId: text('client_id').notNull(),
    ownerId: text('owner_id').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    resource: text('resource').notNull(),
    scopes: text('scopes').array().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('glyph_mcp_authorization_codes_consent_unique').on(
      table.consentId,
    ),
  ],
);

export const glyphMcpTokens = pgTable(
  'glyph_mcp_tokens',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull(),
    ownerId: text('owner_id').notNull(),
    accessTokenHash: text('access_token_hash').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    resource: text('resource').notNull(),
    scopes: text('scopes').array().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    refreshExpiresAt: timestamp('refresh_expires_at', {
      withTimezone: true,
    }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('glyph_mcp_tokens_access_hash_unique').on(
      table.accessTokenHash,
    ),
    uniqueIndex('glyph_mcp_tokens_refresh_hash_unique').on(
      table.refreshTokenHash,
    ),
    index('glyph_mcp_tokens_owner_created_idx').on(
      table.ownerId,
      table.createdAt,
    ),
  ],
);
