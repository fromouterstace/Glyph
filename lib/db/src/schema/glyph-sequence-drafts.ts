import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export type IndividualSequenceDraftStep = {
  subject: string;
  body: string;
  delayHours: number;
  sendDate: string;
  sendTime: string;
};

export const glyphSequenceDraftBatches = pgTable(
  'glyph_sequence_draft_batches',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    externalBatchId: text('external_batch_id').notNull(),
    organizationId: text('organization_id').notNull(),
    leadIds: jsonb('lead_ids').$type<string[]>().notNull(),
    leadIdsHash: text('lead_ids_hash').notNull(),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    unique('glyph_sequence_draft_batches_owner_id_key').on(t.ownerId, t.id),
    uniqueIndex('glyph_sequence_draft_batches_external_idx').on(
      t.ownerId,
      t.externalBatchId,
    ),
    index('glyph_sequence_draft_batches_owner_created_idx').on(
      t.ownerId,
      t.createdAt,
    ),
    check(
      'glyph_sequence_draft_batches_status_check',
      sql`${t.status} in ('open','complete')`,
    ),
    check(
      'glyph_sequence_draft_batches_leads_check',
      sql`jsonb_typeof(${t.leadIds}) = 'array' and jsonb_array_length(${t.leadIds}) between 1 and 200`,
    ),
  ],
);

export const glyphSequenceDrafts = pgTable(
  'glyph_sequence_drafts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    batchId: text('batch_id').notNull(),
    salesforceLeadId: text('salesforce_lead_id').notNull(),
    recipientEmail: text('recipient_email').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    company: text('company').notNull(),
    timeZone: text('time_zone').notNull(),
    timeZoneSource: text('time_zone_source').notNull(),
    researchSummary: text('research_summary').notNull().default(''),
    researchSources: jsonb('research_sources').$type<string[]>().notNull(),
    steps: jsonb('steps').$type<IndividualSequenceDraftStep[]>().notNull(),
    payloadHash: text('payload_hash').notNull(),
    revision: integer('revision').notNull().default(1),
    status: text('status').notNull().default('pending_review'),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    permissionConfirmedAt: timestamp('permission_confirmed_at', {
      withTimezone: true,
    }),
    sequenceId: text('sequence_id'),
    enrollmentId: text('enrollment_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique('glyph_sequence_drafts_owner_id_key').on(t.ownerId, t.id),
    uniqueIndex('glyph_sequence_drafts_batch_lead_idx').on(
      t.ownerId,
      t.batchId,
      t.salesforceLeadId,
    ),
    index('glyph_sequence_drafts_review_idx').on(
      t.ownerId,
      t.status,
      t.createdAt,
    ),
    foreignKey({
      name: 'glyph_sequence_drafts_batch_fk',
      columns: [t.ownerId, t.batchId],
      foreignColumns: [
        glyphSequenceDraftBatches.ownerId,
        glyphSequenceDraftBatches.id,
      ],
    }),
    check(
      'glyph_sequence_drafts_status_check',
      sql`${t.status} in ('pending_review','approved')`,
    ),
    check(
      'glyph_sequence_drafts_steps_check',
      sql`jsonb_typeof(${t.steps}) = 'array' and jsonb_array_length(${t.steps}) between 1 and 12`,
    ),
    check(
      'glyph_sequence_drafts_revision_check',
      sql`${t.revision} between 1 and 1000000`,
    ),
  ],
);

export const glyphSequenceDraftNotifications = pgTable(
  'glyph_sequence_draft_notifications',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    batchId: text('batch_id').notNull(),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    rfcMessageId: text('rfc_message_id').notNull(),
    providerId: text('provider_id'),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique('glyph_sequence_draft_notifications_owner_id_key').on(
      t.ownerId,
      t.id,
    ),
    uniqueIndex('glyph_sequence_draft_notifications_channel_idx').on(
      t.ownerId,
      t.batchId,
      t.channel,
    ),
    uniqueIndex('glyph_sequence_draft_notifications_rfc_idx').on(
      t.rfcMessageId,
    ),
    index('glyph_sequence_draft_notifications_due_idx').on(
      t.status,
      t.nextAt,
    ),
    foreignKey({
      name: 'glyph_sequence_draft_notifications_batch_fk',
      columns: [t.ownerId, t.batchId],
      foreignColumns: [
        glyphSequenceDraftBatches.ownerId,
        glyphSequenceDraftBatches.id,
      ],
    }),
    check(
      'glyph_sequence_draft_notifications_channel_check',
      sql`${t.channel} in ('email','slack')`,
    ),
    check(
      'glyph_sequence_draft_notifications_status_check',
      sql`${t.status} in ('pending','sending','sent','uncertain','blocked')`,
    ),
    check(
      'glyph_sequence_draft_notifications_attempts_check',
      sql`${t.attempts} between 0 and 8`,
    ),
  ],
);

export type GlyphSequenceDraftBatch =
  typeof glyphSequenceDraftBatches.$inferSelect;
export type GlyphSequenceDraft = typeof glyphSequenceDrafts.$inferSelect;
export type GlyphSequenceDraftNotification =
  typeof glyphSequenceDraftNotifications.$inferSelect;
