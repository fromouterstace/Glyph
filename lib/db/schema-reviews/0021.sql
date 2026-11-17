CREATE TABLE "glyph_read_access" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "label" text NOT NULL,
  "token_hash" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone
);
CREATE INDEX "glyph_read_access_owner_idx" ON "glyph_read_access" USING btree ("owner_id","created_at");
CREATE UNIQUE INDEX "glyph_read_access_token_idx" ON "glyph_read_access" USING btree ("token_hash");

CREATE TABLE "glyph_sequences" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "name" text NOT NULL,
  "steps" jsonb NOT NULL,
  "status" text DEFAULT 'paused' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_sequences_owner_id_key" UNIQUE("owner_id","id"),
  CONSTRAINT "glyph_sequences_status_check" CHECK ("glyph_sequences"."status" in ('active','paused','archived')),
  CONSTRAINT "glyph_sequences_steps_check" CHECK (jsonb_typeof("glyph_sequences"."steps") = 'array' and jsonb_array_length("glyph_sequences"."steps") between 1 and 12)
);

CREATE TABLE "glyph_sequence_enrollments" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "sequence_id" text NOT NULL,
  "contact_email" text NOT NULL,
  "contact_name" text NOT NULL,
  "mailbox_email" text NOT NULL,
  "origin" text NOT NULL,
  "steps" jsonb NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "next_step" integer DEFAULT 0 NOT NULL,
  "next_at" timestamp with time zone NOT NULL,
  "claimed_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_sequence_enrollments_owner_id_key" UNIQUE("owner_id","id"),
  CONSTRAINT "glyph_sequence_enrollments_status_check" CHECK ("glyph_sequence_enrollments"."status" in ('active','processing','paused','replied','completed','cancelled','needs_attention')),
  CONSTRAINT "glyph_sequence_enrollments_steps_check" CHECK (jsonb_typeof("glyph_sequence_enrollments"."steps") = 'array' and jsonb_array_length("glyph_sequence_enrollments"."steps") between 1 and 12 and "glyph_sequence_enrollments"."next_step" between 0 and jsonb_array_length("glyph_sequence_enrollments"."steps")),
  CONSTRAINT "glyph_sequence_enrollments_claim_check" CHECK ("glyph_sequence_enrollments"."status" <> 'processing' or "glyph_sequence_enrollments"."claimed_at" is not null),
  CONSTRAINT "glyph_sequence_enrollments_sequence_fk" FOREIGN KEY ("owner_id","sequence_id") REFERENCES "glyph_sequences"("owner_id","id"),
  CONSTRAINT "glyph_sequence_enrollments_contact_fk" FOREIGN KEY ("owner_id","contact_email") REFERENCES "glyph_contacts"("owner_id","email")
);

CREATE TABLE "glyph_sequence_attempts" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "enrollment_id" text NOT NULL,
  "step" integer NOT NULL,
  "message_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "glyph_sequence_attempts_step_check" CHECK ("glyph_sequence_attempts"."step" between 0 and 11),
  CONSTRAINT "glyph_sequence_attempts_enrollment_fk" FOREIGN KEY ("owner_id","enrollment_id") REFERENCES "glyph_sequence_enrollments"("owner_id","id"),
  CONSTRAINT "glyph_sequence_attempts_message_fk" FOREIGN KEY ("owner_id","message_id") REFERENCES "glyph_messages"("owner_id","id")
);

CREATE UNIQUE INDEX "glyph_sequence_attempts_step_idx" ON "glyph_sequence_attempts" USING btree ("enrollment_id","step");
CREATE INDEX "glyph_sequence_attempts_owner_created_idx" ON "glyph_sequence_attempts" USING btree ("owner_id","created_at");
CREATE UNIQUE INDEX "glyph_sequence_enrollments_contact_idx" ON "glyph_sequence_enrollments" USING btree ("sequence_id","contact_email");
CREATE INDEX "glyph_sequence_enrollments_due_idx" ON "glyph_sequence_enrollments" USING btree ("status","next_at");
CREATE INDEX "glyph_sequences_owner_idx" ON "glyph_sequences" USING btree ("owner_id","created_at");
