ALTER TABLE "glyph_attachments" ADD COLUMN "library_category" text;
ALTER TABLE "glyph_attachments" ADD CONSTRAINT "glyph_attachments_library_category_check" CHECK (library_category IS NULL OR library_category IN ('foundational','sales'));
