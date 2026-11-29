CREATE TABLE "glyph_skill_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "request_key" text NOT NULL,
  "skill_id" text NOT NULL,
  "revision" text NOT NULL,
  "prompt" text NOT NULL,
  "company_domain" text,
  "status" text DEFAULT 'queued' NOT NULL,
  "result" text,
  "error" text,
  "attempts" integer DEFAULT 0 NOT NULL,
  "lease_token" text,
  "lease_until" timestamp with time zone,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "glyph_skill_runs_request_idx" ON "glyph_skill_runs" USING btree ("owner_id", "request_key");
CREATE INDEX "glyph_skill_runs_owner_idx" ON "glyph_skill_runs" USING btree ("owner_id", "created_at");
CREATE INDEX "glyph_skill_runs_due_idx" ON "glyph_skill_runs" USING btree ("status", "next_at");
