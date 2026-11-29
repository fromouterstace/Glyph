CREATE TABLE "glyph_company_monitoring" (
  "owner_id" text NOT NULL,
  "domain" text NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_company_monitoring_owner_id_domain_pk" PRIMARY KEY ("owner_id", "domain")
);
CREATE INDEX "glyph_company_monitoring_due_idx" ON "glyph_company_monitoring" USING btree ("enabled", "next_at");
CREATE TABLE "glyph_company_research" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "domain" text NOT NULL,
  "status" text DEFAULT 'queued' NOT NULL,
  "signals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "error" text,
  "attempts" integer DEFAULT 0 NOT NULL,
  "lease_token" text,
  "lease_until" timestamp with time zone,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone
);
CREATE INDEX "glyph_company_research_due_idx" ON "glyph_company_research" USING btree ("status", "next_at");
CREATE INDEX "glyph_company_research_owner_idx" ON "glyph_company_research" USING btree ("owner_id", "domain", "created_at");
