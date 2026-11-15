ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_status_check CHECK (status IN ('draft','sending','uncertain','sent','failed'));
ALTER TABLE glyph_messages ADD CONSTRAINT glyph_messages_sent_at_check CHECK (status <> 'sent' OR sent_at IS NOT NULL);
ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_status_check CHECK (status IN ('pending','sending','sent','uncertain','suppressed'));
ALTER TABLE glyph_deliveries ADD CONSTRAINT glyph_deliveries_sent_gmail_id_check CHECK (status <> 'sent' OR gmail_id IS NOT NULL);
