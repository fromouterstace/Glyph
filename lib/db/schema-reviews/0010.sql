CREATE TABLE glyph_calendar_confirmations (
  offer_id text PRIMARY KEY REFERENCES glyph_calendar_booking_offers(id),
  status text NOT NULL DEFAULT 'pending',
  encrypted_payload text NOT NULL,
  gmail_id text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT glyph_calendar_confirmations_status_check CHECK (status in ('pending', 'sending', 'sent', 'uncertain')),
  CONSTRAINT glyph_calendar_confirmations_sent_check CHECK (status <> 'sent' or gmail_id is not null),
  CONSTRAINT glyph_calendar_confirmations_payload_check CHECK (status = 'sent' or length(encrypted_payload) > 0)
);
CREATE INDEX glyph_calendar_confirmations_status_idx ON glyph_calendar_confirmations(status, updated_at);
