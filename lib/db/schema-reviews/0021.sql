CREATE TABLE "glyph_read_access" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "label" text NOT NULL,
  "token_hash" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone
);
CREATE UNIQUE INDEX "glyph_read_access_token_idx" ON "glyph_read_access" ("token_hash");
CREATE INDEX "glyph_read_access_owner_idx" ON "glyph_read_access" ("owner_id", "created_at");
