CREATE TABLE "glyph_calendar_availability" (
  "owner_id" text PRIMARY KEY NOT NULL,
  "timezone" text DEFAULT 'UTC' NOT NULL,
  "days" integer[] DEFAULT ARRAY[1, 2, 3, 4, 5] NOT NULL,
  "start_time" time DEFAULT '09:00' NOT NULL,
  "end_time" time DEFAULT '17:00' NOT NULL,
  "slot_minutes" integer DEFAULT 30 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_calendar_days_check" CHECK (cardinality("days") between 1 and 7 and "days" <@ ARRAY[1,2,3,4,5,6,7]::integer[]),
  CONSTRAINT "glyph_calendar_hours_check" CHECK ("start_time" < "end_time"),
  CONSTRAINT "glyph_calendar_slot_check" CHECK ("slot_minutes" in (15, 30, 45, 60, 90, 120))
);
