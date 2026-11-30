CREATE TABLE "glyph_mcp_authorization_codes" (
  "code_hash" text PRIMARY KEY NOT NULL,
  "consent_id" text NOT NULL,
  "client_id" text NOT NULL,
  "owner_id" text NOT NULL,
  "redirect_uri" text NOT NULL,
  "code_challenge" text NOT NULL,
  "resource" text NOT NULL,
  "scopes" text[] NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "glyph_mcp_authorization_codes_consent_unique" ON "glyph_mcp_authorization_codes" USING btree ("consent_id");
CREATE TABLE "glyph_mcp_clients" (
  "client_id" text PRIMARY KEY NOT NULL,
  "client_name" text NOT NULL,
  "redirect_uris" text[] NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "glyph_mcp_tokens" (
  "id" text PRIMARY KEY NOT NULL,
  "client_id" text NOT NULL,
  "owner_id" text NOT NULL,
  "access_token_hash" text NOT NULL,
  "refresh_token_hash" text NOT NULL,
  "resource" text NOT NULL,
  "scopes" text[] NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "refresh_expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "glyph_mcp_tokens_access_hash_unique" ON "glyph_mcp_tokens" USING btree ("access_token_hash");
CREATE UNIQUE INDEX "glyph_mcp_tokens_refresh_hash_unique" ON "glyph_mcp_tokens" USING btree ("refresh_token_hash");
CREATE INDEX "glyph_mcp_tokens_owner_created_idx" ON "glyph_mcp_tokens" USING btree ("owner_id", "created_at");
