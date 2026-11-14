CREATE TABLE "glyph_calendar_booking_offers" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "token_hash" text NOT NULL,
  "timezone" text NOT NULL,
  "duration_minutes" integer NOT NULL,
  "offered_slots" jsonb NOT NULL,
  "state" text DEFAULT 'open' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "booked_start" timestamp with time zone,
  "booked_end" timestamp with time zone,
  "guest_email_hash" text,
  "google_event_id" text,
  "booked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_calendar_booking_duration_check" CHECK ("duration_minutes" between 15 and 240 and "duration_minutes" % 15 = 0),
  CONSTRAINT "glyph_calendar_booking_state_check" CHECK ("state" in ('open', 'booked', 'revoked')),
  CONSTRAINT "glyph_calendar_booking_result_check" CHECK (("state" = 'booked' and "booked_start" is not null and "booked_end" is not null and "guest_email_hash" is not null and "google_event_id" is not null and "booked_at" is not null) or ("state" <> 'booked' and "booked_start" is null and "booked_end" is null and "guest_email_hash" is null and "google_event_id" is null and "booked_at" is null)),
  CONSTRAINT "glyph_calendar_booking_slots_check" CHECK (jsonb_typeof("offered_slots") = 'array' and jsonb_array_length("offered_slots") between 1 and 5 and "expires_at" > "created_at")
);
CREATE UNIQUE INDEX "glyph_calendar_booking_token_hash_idx" ON "glyph_calendar_booking_offers" USING btree ("token_hash");
CREATE INDEX "glyph_calendar_booking_owner_state_idx" ON "glyph_calendar_booking_offers" USING btree ("owner_id","state","expires_at");
CREATE INDEX "glyph_calendar_booking_owner_time_idx" ON "glyph_calendar_booking_offers" USING btree ("owner_id","booked_start","booked_end");
