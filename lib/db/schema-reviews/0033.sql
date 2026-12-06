CREATE TABLE glyph_salesforce_calendar_click_settings (
  owner_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  url text NOT NULL DEFAULT '',
  enabled_since timestamptz,
  consent_id text,
  organization_id text,
  user_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glyph_salesforce_calendar_click_settings_consent_check
    CHECK (enabled = false OR (enabled_since IS NOT NULL AND consent_id IS NOT NULL AND organization_id IS NOT NULL AND user_id IS NOT NULL AND url <> ''))
);

CREATE TABLE glyph_salesforce_calendar_click_deliveries (
  message_id text PRIMARY KEY REFERENCES glyph_messages(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES glyph_events(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  consent_id text NOT NULL,
  email_consent_at timestamptz NOT NULL,
  organization_id text NOT NULL,
  user_id text NOT NULL,
  lead_id text,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  error_code text,
  next_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glyph_salesforce_calendar_click_deliveries_status_check
    CHECK (status IN ('pending','sending','sent','uncertain','suppressed','blocked','unmatched')),
  CONSTRAINT glyph_salesforce_calendar_click_deliveries_attempts_check
    CHECK (attempts BETWEEN 0 AND 8),
  CONSTRAINT glyph_salesforce_calendar_click_deliveries_claim_check
    CHECK (status NOT IN ('sending','sent','uncertain') OR attempts > 0),
  CONSTRAINT glyph_salesforce_calendar_click_deliveries_sent_lead_check
    CHECK (status <> 'sent' OR lead_id IS NOT NULL)
);

CREATE UNIQUE INDEX glyph_salesforce_calendar_click_event_idx
  ON glyph_salesforce_calendar_click_deliveries(event_id);
CREATE INDEX glyph_salesforce_calendar_click_due_idx
  ON glyph_salesforce_calendar_click_deliveries(status,next_at,message_id);
