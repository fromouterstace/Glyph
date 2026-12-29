CREATE TABLE "glyph_anthropic_skill_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "plugin" text NOT NULL,
  "skill_id" text NOT NULL,
  "skill_name" text NOT NULL,
  "status" text DEFAULT 'running' NOT NULL,
  "result" text,
  "failure_code" text,
  "source_commit" text NOT NULL,
  "source_files" text[] DEFAULT '{}'::text[] NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_anthropic_skill_runs_status_check" CHECK ("glyph_anthropic_skill_runs"."status" in ('running','completed','failed')),
  CONSTRAINT "glyph_anthropic_skill_runs_result_check" CHECK (("glyph_anthropic_skill_runs"."status" = 'completed' and "glyph_anthropic_skill_runs"."result" is not null and "glyph_anthropic_skill_runs"."failure_code" is null) or ("glyph_anthropic_skill_runs"."status" = 'running' and "glyph_anthropic_skill_runs"."result" is null and "glyph_anthropic_skill_runs"."failure_code" is null) or ("glyph_anthropic_skill_runs"."status" = 'failed' and "glyph_anthropic_skill_runs"."result" is null and "glyph_anthropic_skill_runs"."failure_code" is not null))
);
CREATE INDEX "glyph_anthropic_skill_runs_owner_created_idx" ON "glyph_anthropic_skill_runs" USING btree ("owner_id","created_at");
