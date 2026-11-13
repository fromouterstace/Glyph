CREATE TABLE "glyph_companies" (
  "owner_id" text NOT NULL,
  "domain" text NOT NULL,
  "name" text NOT NULL,
  "website" text DEFAULT '' NOT NULL,
  "social_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
  CONSTRAINT "glyph_companies_owner_id_domain_pk" PRIMARY KEY ("owner_id", "domain"),
  CONSTRAINT "glyph_companies_name_check" CHECK (length(btrim("name")) between 1 and 200),
  CONSTRAINT "glyph_companies_domain_check" CHECK ("domain" = lower("domain") and length("domain") between 3 and 253),
  CONSTRAINT "glyph_companies_social_links_check" CHECK (jsonb_typeof("social_links") = 'array' and jsonb_array_length("social_links") <= 5)
);
