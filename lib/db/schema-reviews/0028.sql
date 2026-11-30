ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "title" text;
ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "phone" text;
ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "company_name" text;
ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "website" text;
ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "social_links" jsonb;
ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "company_key" text;
ALTER TABLE "glyph_salesforce_crm_records" ADD COLUMN "company_domain" text;
CREATE INDEX "glyph_salesforce_crm_company_idx" ON "glyph_salesforce_crm_records" USING btree ("organization_id", "available", "company_key", "salesforce_id");
