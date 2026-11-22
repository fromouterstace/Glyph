CREATE TABLE "glyph_crm_records" (
  "owner_id" text NOT NULL,
  "contact_email" text NOT NULL,
  "stage" text,
  "closed_outcome" text,
  "notes" text DEFAULT '' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("owner_id", "contact_email"),
  FOREIGN KEY ("owner_id", "contact_email") REFERENCES "public"."glyph_contacts" ("owner_id", "email"),
  CONSTRAINT "glyph_crm_stage_check" CHECK ("stage" IS NULL OR "stage" IN ('GTM Lead', 'GTM Qualified Lead', 'Sales Lead', 'Sales Qualified Lead', 'Sales Opportunity', 'Sales Qualified Opportunity', 'Closed Opportunity', 'Sales Opportunity Nurture', 'Sales Opportunity Ghost', 'GTM Nurture', 'Marketing Qualified Lead', 'Marketing Qualified Opportunity', 'Marketing Lead', 'Marketing Opportunity')),
  CONSTRAINT "glyph_crm_outcome_check" CHECK (("stage" IS NOT DISTINCT FROM 'Closed Opportunity' AND "closed_outcome" IN ('Lost', 'Won') AND "closed_outcome" IS NOT NULL) OR ("stage" IS DISTINCT FROM 'Closed Opportunity' AND "closed_outcome" IS NULL)),
  CONSTRAINT "glyph_crm_notes_check" CHECK (length("notes") <= 10000)
);
