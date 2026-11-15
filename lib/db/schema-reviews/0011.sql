CREATE UNIQUE INDEX glyph_events_message_id_id_unique ON glyph_events (message_id, id);
ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_owner_message_fk FOREIGN KEY (owner_id, message_id) REFERENCES glyph_messages (owner_id, id) ON DELETE CASCADE;
ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_message_event_fk FOREIGN KEY (message_id, event_id) REFERENCES glyph_events (message_id, id) ON DELETE CASCADE;
