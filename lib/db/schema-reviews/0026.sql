CREATE TABLE "glyph_calendar_salesforce_conversions" (
  "offer_id" text PRIMARY KEY NOT NULL,
  "status" text DEFAULT 'queued' NOT NULL,
  "encrypted_payload" text NOT NULL,
  "organization_id" text,
  "user_id" text,
  "opportunity_id" text,
  "error_code" text,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "lease_until" timestamp with time zone,
  "lease_token" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_calendar_salesforce_conversions_status_check" CHECK ("status" in ('queued', 'processing', 'retry', 'converted', 'already_converted', 'no_match', 'ambiguous', 'blocked')),
  CONSTRAINT "glyph_calendar_salesforce_conversions_lease_check" CHECK (("status" = 'processing' and "lease_token" is not null and "lease_until" is not null) or ("status" <> 'processing' and "lease_token" is null and "lease_until" is null)),
  CONSTRAINT "glyph_calendar_salesforce_conversions_identity_check" CHECK (("organization_id" is null and "user_id" is null) or ("organization_id" is not null and "user_id" is not null)),
  CONSTRAINT "glyph_calendar_salesforce_conversions_payload_check" CHECK (("status" in ('queued', 'processing', 'retry') and length("encrypted_payload") > 0) or ("status" in ('converted', 'already_converted', 'no_match', 'ambiguous', 'blocked') and "encrypted_payload" = '')),
  CONSTRAINT "glyph_calendar_salesforce_conversions_opportunity_check" CHECK ("status" <> 'converted' or "opportunity_id" is not null),
  CONSTRAINT "glyph_calendar_salesforce_conversions_offer_fk" FOREIGN KEY ("offer_id") REFERENCES "glyph_calendar_booking_offers"("id")
);
CREATE INDEX "glyph_calendar_salesforce_conversions_due_idx" ON "glyph_calendar_salesforce_conversions" USING btree ("status", "next_at", "offer_id");
