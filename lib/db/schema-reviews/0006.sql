CREATE TABLE glyph_message_threads (
  message_id text PRIMARY KEY REFERENCES glyph_messages(id),
  conversation_id text NOT NULL,
  reference_ids text[] NOT NULL DEFAULT '{}',
  sender_email text NOT NULL DEFAULT '',
  headers_checked boolean NOT NULL DEFAULT false
);
CREATE INDEX glyph_threads_conversation_idx ON glyph_message_threads (conversation_id, message_id);
CREATE INDEX glyph_threads_references_idx ON glyph_message_threads USING gin (reference_ids);
