ALTER TABLE "glyph_company_research" ADD COLUMN "evidence" text;
ALTER TABLE "glyph_company_research" ADD COLUMN "automation" boolean DEFAULT false NOT NULL;
CREATE TABLE "glyph_sdr_automation" (
  "owner_id" text PRIMARY KEY NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "offering" text DEFAULT '' NOT NULL,
  "generation_day" text DEFAULT '' NOT NULL,
  "generation_requests" integer DEFAULT 0 NOT NULL,
  "baseline_at" timestamp with time zone,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "glyph_sdr_automation_due_idx" ON "glyph_sdr_automation" USING btree ("enabled", "next_at");
CREATE TABLE "glyph_sdr_discoveries" (
  "owner_id" text NOT NULL,
  "domain" text NOT NULL,
  "state" text DEFAULT 'pending' NOT NULL,
  "research_id" text,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_sdr_discoveries_owner_id_domain_pk" PRIMARY KEY ("owner_id", "domain")
);
CREATE INDEX "glyph_sdr_discoveries_due_idx" ON "glyph_sdr_discoveries" USING btree ("owner_id", "state", "next_at");
CREATE TABLE "glyph_sdr_drafts" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "domain" text NOT NULL,
  "research_id" text NOT NULL,
  "offering" text NOT NULL,
  "automatic" boolean DEFAULT true NOT NULL,
  "status" text DEFAULT 'queued' NOT NULL,
  "revision" integer DEFAULT 1 NOT NULL,
  "steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "skill_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "skill_revision" text NOT NULL,
  "recipient_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "approved_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "approval_hash" text,
  "approved_at" timestamp with time zone,
  "sequence_id" text,
  "error" text,
  "attempts" integer DEFAULT 0 NOT NULL,
  "lease_token" text,
  "lease_until" timestamp with time zone,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "glyph_sdr_drafts_research_idx" ON "glyph_sdr_drafts" USING btree ("owner_id", "research_id");
CREATE UNIQUE INDEX "glyph_sdr_drafts_sequence_idx" ON "glyph_sdr_drafts" USING btree ("sequence_id");
CREATE INDEX "glyph_sdr_drafts_owner_idx" ON "glyph_sdr_drafts" USING btree ("owner_id", "created_at");
CREATE INDEX "glyph_sdr_drafts_due_idx" ON "glyph_sdr_drafts" USING btree ("status", "next_at");
