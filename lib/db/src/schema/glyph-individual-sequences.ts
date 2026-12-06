import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  integer,
  jsonb,
  timestamp,
  unique,
  index,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';

export type IndividualSequenceStep = {
  subject: string;
  body: string;
  sendDate: string;
  sendTime: string;
};

export const glyphIndividualBatches = pgTable(
  'glyph_individual_batches',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    externalId: text('external_id').notNull(),
    batchName: text('batch_name'),
    organizationId: text('organization_id').notNull(),
    leadIds: jsonb('lead_ids').$type<string[]>().notNull(),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [
    unique('glyph_individual_batches_owner_key').on(t.ownerId, t.id),
    unique('glyph_individual_batches_external_key').on(t.ownerId, t.externalId),
    check(
      'glyph_individual_batches_status_check',
      sql`${t.status} in ('open','complete')`,
    ),
    check(
      'glyph_individual_batches_count_check',
      sql`jsonb_typeof(${t.leadIds}) = 'array' and jsonb_array_length(${t.leadIds}) between 1 and 200`,
    ),
  ],
);

export const glyphIndividualDrafts = pgTable(
  'glyph_individual_drafts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    batchId: text('batch_id').notNull(),
    leadId: text('lead_id').notNull(),
    email: text('email').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    company: text('company').notNull(),
    timeZone: text('time_zone').notNull(),
    timeZoneSource: text('time_zone_source').notNull(),
    researchSummary: text('research_summary').notNull().default(''),
    researchSources: jsonb('research_sources')
      .$type<string[]>()
      .notNull()
      .default([]),
    steps: jsonb('steps').$type<IndividualSequenceStep[]>().notNull(),
    payloadHash: text('payload_hash').notNull(),
    revision: integer('revision').notNull().default(1),
    status: text('status').notNull().default('pending_review'),
    sequenceId: text('sequence_id'),
    enrollmentId: text('enrollment_id'),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('glyph_individual_drafts_lead_key').on(t.batchId, t.leadId),
    index('glyph_individual_drafts_review_idx').on(
      t.ownerId,
      t.status,
      t.createdAt,
    ),
    foreignKey({
      name: 'glyph_individual_drafts_batch_fk',
      columns: [t.ownerId, t.batchId],
      foreignColumns: [
        glyphIndividualBatches.ownerId,
        glyphIndividualBatches.id,
      ],
    }),
    check(
      'glyph_individual_drafts_status_check',
      sql`${t.status} in ('pending_review','approved')`,
    ),
    check(
      'glyph_individual_drafts_zone_check',
      sql`${t.timeZoneSource} in ('salesforce','fallback')`,
    ),
    check('glyph_individual_drafts_revision_check', sql`${t.revision} > 0`),
    check(
      'glyph_individual_drafts_steps_check',
      sql`jsonb_typeof(${t.steps}) = 'array' and jsonb_array_length(${t.steps}) between 1 and 12`,
    ),
    check(
      'glyph_individual_drafts_approval_check',
      sql`${t.status} <> 'approved' or (${t.approvedBy} is not null and ${t.approvedAt} is not null and ${t.sequenceId} is not null and ${t.enrollmentId} is not null)`,
    ),
  ],
);

export const glyphIndividualNotifications = pgTable(
  'glyph_individual_notifications',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    batchId: text('batch_id').notNull(),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('pending'),
    providerId: text('provider_id'),
    lastError: text('last_error'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('glyph_individual_notifications_channel_key').on(
      t.batchId,
      t.channel,
    ),
    index('glyph_individual_notifications_status_idx').on(
      t.status,
      t.updatedAt,
    ),
    foreignKey({
      name: 'glyph_individual_notifications_batch_fk',
      columns: [t.ownerId, t.batchId],
      foreignColumns: [
        glyphIndividualBatches.ownerId,
        glyphIndividualBatches.id,
      ],
    }),
    check(
      'glyph_individual_notifications_channel_check',
      sql`${t.channel} in ('email','slack')`,
    ),
    check(
      'glyph_individual_notifications_status_check',
      sql`${t.status} in ('pending','sending','sent','uncertain','failed')`,
    ),
  ],
);
