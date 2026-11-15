CREATE UNIQUE INDEX glyph_messages_owner_id_unique ON glyph_messages (owner_id, id);
CREATE UNIQUE INDEX glyph_events_message_id_id_unique ON glyph_events (message_id, id);
