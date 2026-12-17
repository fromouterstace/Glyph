CREATE TABLE glyph_native_sync_states (
  owner_id text PRIMARY KEY NOT NULL,
  mailbox_identity_hash text NOT NULL,
  query_after date NOT NULL,
  page_token text,
  lease_token text,
  lease_until timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
