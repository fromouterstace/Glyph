import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  jsonb,
  integer,
  unique,
  uniqueIndex,
  index,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { glyphContacts } from './glyph-contacts';
import { glyphMessages } from './glyph';

export type SequenceStepCopy = {
  subject: string;
  body: string;
  bodyHtml?: string | null;
};

export type SequenceStep = SequenceStepCopy & {
  delayHours: number;
  variantB?: SequenceStepCopy;
  experimentId?: string;
  experimentVariant?: 'A' | 'B';
};

export const glyphSequences = pgTable(
  'glyph_sequences',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    steps: jsonb('steps').$type<SequenceStep[]>().notNull(),
    status: text('status').notNull().default('paused'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('glyph_sequences_owner_id_key').on(t.ownerId, t.id),
    index('glyph_sequences_owner_idx').on(t.ownerId, t.createdAt),
    check(
      'glyph_sequences_status_check',
      sql`${t.status} in ('active','paused','archived')`,
    ),
    check(
      'glyph_sequences_steps_check',
      sql`jsonb_typeof(${t.steps}) = 'array' and jsonb_array_length(${t.steps}) between 1 and 12`,
    ),
  ],
);

export const glyphSequenceEnrollments = pgTable(
  'glyph_sequence_enrollments',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    sequenceId: text('sequence_id').notNull(),
    contactEmail: text('contact_email').notNull(),
    contactName: text('contact_name').notNull(),
    mailboxEmail: text('mailbox_email').notNull(),
    origin: text('origin').notNull(),
    steps: jsonb('steps').$type<SequenceStep[]>().notNull(),
    status: text('status').notNull().default('active'),
    nextStep: integer('next_step').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('glyph_sequence_enrollments_owner_id_key').on(t.ownerId, t.id),
    uniqueIndex('glyph_sequence_enrollments_contact_idx').on(
      t.sequenceId,
      t.contactEmail,
    ),
    index('glyph_sequence_enrollments_due_idx').on(t.status, t.nextAt),
    foreignKey({
      name: 'glyph_sequence_enrollments_sequence_fk',
      columns: [t.ownerId, t.sequenceId],
      foreignColumns: [glyphSequences.ownerId, glyphSequences.id],
    }),
    foreignKey({
      name: 'glyph_sequence_enrollments_contact_fk',
      columns: [t.ownerId, t.contactEmail],
      foreignColumns: [glyphContacts.ownerId, glyphContacts.email],
    }),
    check(
      'glyph_sequence_enrollments_status_check',
      sql`${t.status} in ('active','processing','paused','replied','completed','cancelled','needs_attention')`,
    ),
    check(
      'glyph_sequence_enrollments_steps_check',
      sql`jsonb_typeof(${t.steps}) = 'array' and jsonb_array_length(${t.steps}) between 1 and 12 and ${t.nextStep} between 0 and jsonb_array_length(${t.steps})`,
    ),
    check(
      'glyph_sequence_enrollments_claim_check',
      sql`${t.status} <> 'processing' or ${t.claimedAt} is not null`,
    ),
  ],
);

export const glyphSequenceAttempts = pgTable(
  'glyph_sequence_attempts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    enrollmentId: text('enrollment_id').notNull(),
    step: integer('step').notNull(),
    messageId: text('message_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('glyph_sequence_attempts_step_idx').on(t.enrollmentId, t.step),
    index('glyph_sequence_attempts_owner_created_idx').on(
      t.ownerId,
      t.createdAt,
    ),
    foreignKey({
      name: 'glyph_sequence_attempts_enrollment_fk',
      columns: [t.ownerId, t.enrollmentId],
      foreignColumns: [
        glyphSequenceEnrollments.ownerId,
        glyphSequenceEnrollments.id,
      ],
    }),
    foreignKey({
      name: 'glyph_sequence_attempts_message_fk',
      columns: [t.ownerId, t.messageId],
      foreignColumns: [glyphMessages.ownerId, glyphMessages.id],
    }),
    check(
      'glyph_sequence_attempts_step_check',
      sql`${t.step} between 0 and 11`,
    ),
  ],
);

export const insertSequenceSchema = createInsertSchema(glyphSequences).omit({
  createdAt: true,
});
export type SequenceEnrollment = typeof glyphSequenceEnrollments.$inferSelect;
