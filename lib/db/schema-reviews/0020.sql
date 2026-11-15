ALTER TABLE "glyph_attachments" ADD COLUMN "library_cohort" text;
ALTER TABLE "glyph_attachments" ADD CONSTRAINT "glyph_attachments_library_cohort_check" CHECK (library_cohort IS NULL OR library_cohort IN ('inbound_copy','outbound_copy','sequitor_copy','other'));
