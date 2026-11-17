-- DRAFT ONLY: development, after stage-one Publish and read-only verification.
-- This separate stage is not authorized by choosing the staged preparation.
BEGIN;
SET LOCAL search_path = public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "glyph_sequence_enrollments" ADD CONSTRAINT "glyph_sequence_enrollments_contact_fk"
  FOREIGN KEY ("owner_id","contact_id") REFERENCES "glyph_contacts"("owner_id","id")
  ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT;
