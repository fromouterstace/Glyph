CREATE TABLE "glyph_salesforce_settings" (
  "owner_id" text PRIMARY KEY NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "enabled_since" timestamp with time zone NOT NULL,
  "consent_id" text NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "glyph_salesforce_deliveries" (
  "event_id" text PRIMARY KEY NOT NULL REFERENCES "glyph_events"("id"),
  "consent_id" text NOT NULL,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "targets" jsonb,
  "error_code" text,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_salesforce_deliveries_status_check" CHECK ("status" IN ('pending','sending','sent','uncertain','suppressed','blocked','unmatched')),
  CONSTRAINT "glyph_salesforce_deliveries_attempts_check" CHECK ("attempts" BETWEEN 0 AND 8),
  CONSTRAINT "glyph_salesforce_deliveries_claim_check" CHECK ("status" NOT IN ('sending','sent','uncertain') OR "attempts" > 0)
);
CREATE INDEX "glyph_salesforce_deliveries_due_idx" ON "glyph_salesforce_deliveries" ("status","next_at","event_id");
