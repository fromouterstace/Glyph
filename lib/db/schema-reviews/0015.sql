ALTER TABLE "glyph_contacts" ADD CONSTRAINT "glyph_contacts_email_canonical_check" CHECK (email = lower(btrim(email)) AND length(email) <= 254 AND email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$');

ALTER TABLE "glyph_contacts" ADD CONSTRAINT "glyph_contacts_email_suffix_check" CHECK (email_suffix = lower(btrim(email_suffix)) AND length(email_suffix) <= 253 AND email_suffix = split_part(email, '@', 2));
