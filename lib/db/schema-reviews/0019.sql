-- DRAFT: development only; requires two-person approval and matching source changes.
-- Not a runtime migration or an instruction to execute against production.
BEGIN;
SET LOCAL search_path = public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "glyph_message_attachments" DROP CONSTRAINT "glyph_message_attachments_owner_attachment_fk";
ALTER TABLE "glyph_message_attachments" DROP CONSTRAINT "glyph_message_attachments_owner_message_fk";

ALTER TABLE "glyph_attachments" ADD CONSTRAINT "glyph_attachments_owner_id_unique" UNIQUE USING INDEX "glyph_attachments_owner_id_unique";
ALTER TABLE "glyph_messages" ADD CONSTRAINT "glyph_messages_owner_id_unique" UNIQUE USING INDEX "glyph_messages_owner_id_unique";

ALTER TABLE "glyph_calendar_booking_offers" ADD CONSTRAINT "glyph_booking_slots_roundtrip_candidate" CHECK ((CASE
  WHEN jsonb_typeof("offered_slots") = 'array' THEN
    jsonb_array_length("offered_slots") between 1 and 5
    AND (CASE WHEN jsonb_array_length("offered_slots") > 0 THEN COALESCE(
      jsonb_typeof(("offered_slots" -> 0)) = 'object'
      AND jsonb_typeof(("offered_slots" -> 0) -> 'start') = 'string'
      AND jsonb_typeof(("offered_slots" -> 0) -> 'end') = 'string'
      AND (("offered_slots" -> 0) ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND (("offered_slots" -> 0) ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND ((("offered_slots" -> 0) ->> 'end'))::timestamptz - ((("offered_slots" -> 0) ->> 'start'))::timestamptz = "duration_minutes" * interval '1 minute',
      false) ELSE true END
    AND CASE WHEN jsonb_array_length("offered_slots") > 1 THEN COALESCE(
      jsonb_typeof(("offered_slots" -> 1)) = 'object'
      AND jsonb_typeof(("offered_slots" -> 1) -> 'start') = 'string'
      AND jsonb_typeof(("offered_slots" -> 1) -> 'end') = 'string'
      AND (("offered_slots" -> 1) ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND (("offered_slots" -> 1) ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND ((("offered_slots" -> 1) ->> 'end'))::timestamptz - ((("offered_slots" -> 1) ->> 'start'))::timestamptz = "duration_minutes" * interval '1 minute',
      false) ELSE true END
    AND CASE WHEN jsonb_array_length("offered_slots") > 2 THEN COALESCE(
      jsonb_typeof(("offered_slots" -> 2)) = 'object'
      AND jsonb_typeof(("offered_slots" -> 2) -> 'start') = 'string'
      AND jsonb_typeof(("offered_slots" -> 2) -> 'end') = 'string'
      AND (("offered_slots" -> 2) ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND (("offered_slots" -> 2) ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND ((("offered_slots" -> 2) ->> 'end'))::timestamptz - ((("offered_slots" -> 2) ->> 'start'))::timestamptz = "duration_minutes" * interval '1 minute',
      false) ELSE true END
    AND CASE WHEN jsonb_array_length("offered_slots") > 3 THEN COALESCE(
      jsonb_typeof(("offered_slots" -> 3)) = 'object'
      AND jsonb_typeof(("offered_slots" -> 3) -> 'start') = 'string'
      AND jsonb_typeof(("offered_slots" -> 3) -> 'end') = 'string'
      AND (("offered_slots" -> 3) ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND (("offered_slots" -> 3) ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND ((("offered_slots" -> 3) ->> 'end'))::timestamptz - ((("offered_slots" -> 3) ->> 'start'))::timestamptz = "duration_minutes" * interval '1 minute',
      false) ELSE true END
    AND CASE WHEN jsonb_array_length("offered_slots") > 4 THEN COALESCE(
      jsonb_typeof(("offered_slots" -> 4)) = 'object'
      AND jsonb_typeof(("offered_slots" -> 4) -> 'start') = 'string'
      AND jsonb_typeof(("offered_slots" -> 4) -> 'end') = 'string'
      AND (("offered_slots" -> 4) ->> 'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND (("offered_slots" -> 4) ->> 'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      AND ((("offered_slots" -> 4) ->> 'end'))::timestamptz - ((("offered_slots" -> 4) ->> 'start'))::timestamptz = "duration_minutes" * interval '1 minute',
      false) ELSE true END)
    AND ("state" <> 'booked' OR COALESCE(
      "booked_start" = ANY(ARRAY[
        CASE WHEN jsonb_array_length("offered_slots") > 0 THEN ((("offered_slots" -> 0) ->> 'start'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 1 THEN ((("offered_slots" -> 1) ->> 'start'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 2 THEN ((("offered_slots" -> 2) ->> 'start'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 3 THEN ((("offered_slots" -> 3) ->> 'start'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 4 THEN ((("offered_slots" -> 4) ->> 'start'))::timestamptz ELSE NULL::timestamptz END
      ])
      AND "booked_end" = ANY(ARRAY[
        CASE WHEN jsonb_array_length("offered_slots") > 0 THEN ((("offered_slots" -> 0) ->> 'end'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 1 THEN ((("offered_slots" -> 1) ->> 'end'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 2 THEN ((("offered_slots" -> 2) ->> 'end'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 3 THEN ((("offered_slots" -> 3) ->> 'end'))::timestamptz ELSE NULL::timestamptz END,
        CASE WHEN jsonb_array_length("offered_slots") > 4 THEN ((("offered_slots" -> 4) ->> 'end'))::timestamptz ELSE NULL::timestamptz END
      ])
      AND "booked_end" - "booked_start" = "duration_minutes" * interval '1 minute',
      false))
  ELSE false
END) IS TRUE);

ALTER TABLE "glyph_calendar_booking_offers" DROP CONSTRAINT "glyph_calendar_booking_slots_semantics_check";
ALTER TABLE "glyph_calendar_booking_offers" RENAME CONSTRAINT "glyph_booking_slots_roundtrip_candidate" TO "glyph_calendar_booking_slots_semantics_check";
COMMIT;
