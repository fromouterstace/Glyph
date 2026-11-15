-- DRAFT: development only; gated on verified production prerequisites after Publish 1.
-- Not a runtime migration or an instruction to execute against production.
BEGIN;
SET LOCAL search_path = public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE "glyph_message_attachments" ADD CONSTRAINT "glyph_message_attachments_owner_attachment_fk" FOREIGN KEY ("owner_id","attachment_id") REFERENCES "glyph_attachments"("owner_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "glyph_message_attachments" ADD CONSTRAINT "glyph_message_attachments_owner_message_fk" FOREIGN KEY ("owner_id","message_id") REFERENCES "glyph_messages"("owner_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION;
COMMIT;
