CREATE TABLE glyph_event_telemetry (
  event_id text PRIMARY KEY NOT NULL REFERENCES glyph_events(id),
  owner_id text NOT NULL,
  ip_ciphertext text,
  user_agent_ciphertext text,
  ip_hash text,
  asn integer,
  network_provider text,
  network_type text DEFAULT 'unknown' NOT NULL,
  is_proxy boolean DEFAULT false NOT NULL,
  is_bot boolean DEFAULT false NOT NULL,
  is_internal boolean DEFAULT false NOT NULL,
  elapsed_seconds integer,
  expires_at timestamp with time zone,
  captured_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX glyph_event_telemetry_expiry_idx ON glyph_event_telemetry USING btree (expires_at);
CREATE INDEX glyph_event_telemetry_owner_idx ON glyph_event_telemetry USING btree (owner_id,captured_at);
CREATE TABLE glyph_event_classifications (
  event_id text NOT NULL REFERENCES glyph_events(id),
  version integer NOT NULL,
  classification text NOT NULL,
  confidence integer NOT NULL,
  reasons text[] NOT NULL,
  duplicate boolean DEFAULT false NOT NULL,
  classified_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT glyph_event_classifications_event_id_version_pk PRIMARY KEY (event_id,version),
  CONSTRAINT glyph_event_classifications_kind_check CHECK (classification IN ('LIKELY_HUMAN','LIKELY_AUTOMATED','PRIVACY_PROXY','SECURITY_SCANNER','SENDER_SELF_OPEN','UNKNOWN')),
  CONSTRAINT glyph_event_classifications_confidence_check CHECK (confidence BETWEEN 0 AND 100)
);
CREATE TABLE glyph_privacy_settings (
  owner_id text PRIMARY KEY NOT NULL,
  capture_network boolean DEFAULT true NOT NULL,
  retention_days integer DEFAULT 30 NOT NULL,
  internal_networks text[] DEFAULT '{}'::text[] NOT NULL,
  internal_emails text[] DEFAULT '{}'::text[] NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT glyph_privacy_settings_retention_check CHECK (retention_days BETWEEN 1 AND 365)
);
CREATE TABLE glyph_tracking_optouts (
  owner_id text NOT NULL,
  email text NOT NULL,
  active boolean DEFAULT true NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT glyph_tracking_optouts_owner_id_email_pk PRIMARY KEY (owner_id,email)
);
CREATE TABLE glyph_tracking_access_log (
  id text PRIMARY KEY NOT NULL,
  owner_id text NOT NULL,
  action text NOT NULL,
  subject text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX glyph_tracking_access_log_owner_idx ON glyph_tracking_access_log USING btree (owner_id,created_at);
