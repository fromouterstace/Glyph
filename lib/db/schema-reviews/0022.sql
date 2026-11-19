CREATE TABLE "glyph_slack_settings" (
  "owner_id" text PRIMARY KEY NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "enabled_since" timestamp with time zone NOT NULL,
  "consent_id" text NOT NULL,
  "team_id" text NOT NULL,
  "channel_id" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "glyph_slack_deliveries" (
  "event_id" text PRIMARY KEY NOT NULL,
  "consent_id" text NOT NULL,
  "team_id" text NOT NULL,
  "channel_id" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "slack_ts" text,
  "error_code" text,
  CONSTRAINT "glyph_slack_deliveries_event_id_glyph_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."glyph_events"("id"),
  CONSTRAINT "glyph_slack_deliveries_status_check" CHECK ("status" IN ('pending','sending','sent','uncertain','suppressed','blocked')),
  CONSTRAINT "glyph_slack_deliveries_attempts_check" CHECK ("attempts" BETWEEN 0 AND 8),
  CONSTRAINT "glyph_slack_deliveries_sent_check" CHECK ("status" <> 'sent' OR ("slack_ts" IS NOT NULL AND "attempts" > 0)),
  CONSTRAINT "glyph_slack_deliveries_claim_check" CHECK ("status" NOT IN ('sending','uncertain') OR "attempts" > 0)
);
CREATE INDEX "glyph_slack_deliveries_due_idx" ON "glyph_slack_deliveries" USING btree ("status","next_at","event_id");
