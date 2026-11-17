-- DRAFT ONLY: protected development change; two scoped approvals are pending.
-- Never execute against production or from startup/build hooks.
-- Matching source/readiness changes in README.md must accompany this draft.
BEGIN;
SET LOCAL search_path = public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

LOCK TABLE "glyph_contacts", "glyph_sequence_enrollments" IN ACCESS EXCLUSIVE MODE;
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM "glyph_sequence_enrollments") THEN
    RAISE EXCEPTION 'Sequence enrollment is no longer empty; stop for a separately reviewed preserving backfill';
  END IF;
END
$guard$;

ALTER TABLE "glyph_contacts" ADD CONSTRAINT "glyph_contacts_owner_id_unique" UNIQUE ("owner_id","id");
ALTER TABLE "glyph_sequence_enrollments" ADD COLUMN "contact_id" text NOT NULL;
ALTER TABLE "glyph_sequence_enrollments" DROP CONSTRAINT "glyph_sequence_enrollments_contact_fk";

COMMIT;
