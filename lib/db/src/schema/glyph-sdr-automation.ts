import {
  pgTable,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  primaryKey,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export type SdrEmailStep = {
  subject: string;
  body: string;
  bodyHtml?: string;
  delayHours: number;
};
export type SdrApprovedRecipient = {
  contactId: string;
  email: string;
  stepsHash: string;
};

export const glyphSdrAutomation = pgTable(
  'glyph_sdr_automation',
  {
    ownerId: text('owner_id').primaryKey(),
    enabled: boolean('enabled').notNull().default(false),
    offering: text('offering').notNull().default(''),
    generationDay: text('generation_day').notNull().default(''),
    generationRequests: integer('generation_requests').notNull().default(0),
    baselineAt: timestamp('baseline_at', { withTimezone: true }),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('glyph_sdr_automation_due_idx').on(t.enabled, t.nextAt)],
);

export const glyphSdrDiscoveries = pgTable(
  'glyph_sdr_discoveries',
  {
    ownerId: text('owner_id').notNull(),
    domain: text('domain').notNull(),
    state: text('state').notNull().default('pending'),
    researchId: text('research_id'),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.domain] }),
    index('glyph_sdr_discoveries_due_idx').on(t.ownerId, t.state, t.nextAt),
  ],
);

export const glyphSdrDrafts = pgTable(
  'glyph_sdr_drafts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    domain: text('domain').notNull(),
    researchId: text('research_id').notNull(),
    offering: text('offering').notNull(),
    automatic: boolean('automatic').notNull().default(true),
    status: text('status').notNull().default('queued'),
    revision: integer('revision').notNull().default(1),
    steps: jsonb('steps').$type<SdrEmailStep[]>().notNull().default([]),
    sources: jsonb('sources').$type<unknown[]>().notNull().default([]),
    skillIds: jsonb('skill_ids').$type<string[]>().notNull().default([]),
    skillRevision: text('skill_revision').notNull(),
    recipientIds: jsonb('recipient_ids')
      .$type<string[]>()
      .notNull()
      .default([]),
    approvedRecipients: jsonb('approved_recipients')
      .$type<SdrApprovedRecipient[]>()
      .notNull()
      .default([]),
    approvalHash: text('approval_hash'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    sequenceId: text('sequence_id'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    leaseToken: text('lease_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('glyph_sdr_drafts_research_idx').on(t.ownerId, t.researchId),
    uniqueIndex('glyph_sdr_drafts_sequence_idx').on(t.sequenceId),
    index('glyph_sdr_drafts_owner_idx').on(t.ownerId, t.createdAt),
    index('glyph_sdr_drafts_due_idx').on(t.status, t.nextAt),
  ],
);
