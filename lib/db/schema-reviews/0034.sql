CREATE TABLE glyph_discord_deliveries (
  event_id text PRIMARY KEY NOT NULL REFERENCES glyph_events(id),
  status text DEFAULT 'pending' NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  next_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  error_code text,
  CONSTRAINT glyph_discord_deliveries_status_check CHECK (status IN ('pending','sending','sent','uncertain','suppressed','blocked')),
  CONSTRAINT glyph_discord_deliveries_attempts_check CHECK (attempts BETWEEN 0 AND 3),
  CONSTRAINT glyph_discord_deliveries_claim_check CHECK (status NOT IN ('sending','uncertain','sent') OR attempts > 0)
);
CREATE INDEX glyph_discord_deliveries_due_idx ON glyph_discord_deliveries USING btree (status,next_at,event_id);
