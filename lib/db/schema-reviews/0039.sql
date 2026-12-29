ALTER TABLE "glyph_anthropic_skill_runs" ADD COLUMN "started_at" timestamp with time zone;
CREATE INDEX "glyph_anthropic_skill_runs_owner_started_idx" ON "glyph_anthropic_skill_runs" USING btree ("owner_id", "started_at");
