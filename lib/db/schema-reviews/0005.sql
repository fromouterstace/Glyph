CREATE UNIQUE INDEX glyph_messages_owner_id_unique ON glyph_messages(owner_id, id);
CREATE TABLE glyph_message_threads (
  message_id text PRIMARY KEY,
  owner_id text NOT NULL,
  conversation_id text NOT NULL,
  reference_ids text[] NOT NULL DEFAULT '{}',
  sender_email text NOT NULL DEFAULT '',
  headers_checked boolean NOT NULL DEFAULT false,
  FOREIGN KEY (owner_id, message_id) REFERENCES glyph_messages(owner_id, id)
);
CREATE INDEX glyph_threads_owner_conversation_idx ON glyph_message_threads(owner_id, conversation_id);
CREATE INDEX glyph_threads_references_idx ON glyph_message_threads USING gin(reference_ids);
