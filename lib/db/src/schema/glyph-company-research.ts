import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';

export const glyphCompanyResearchSettings = pgTable(
  'glyph_company_research_settings',
  {
    ownerId: text('owner_id').primaryKey(),
    enabled: boolean('enabled').notNull().default(false),
    baselineComplete: boolean('baseline_complete').notNull().default(false),
    cursor: text('cursor').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export const glyphCompanyResearchJobs = pgTable(
  'glyph_company_research_jobs',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    companyId: text('company_id').notNull(),
    companyName: text('company_name').notNull(),
    domain: text('domain'),
    website: text('website').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    claimId: text('claim_id'),
    claimExpiresAt: timestamp('claim_expires_at', { withTimezone: true }),
    failureCode: text('failure_code'),
    result: jsonb('result'),
    resultHash: text('result_hash'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('glyph_company_research_company_idx').on(
      t.ownerId,
      t.companyId,
    ),
    uniqueIndex('glyph_company_research_claim_idx')
      .on(t.ownerId, t.claimId)
      .where(sql`${t.claimId} is not null`),
    index('glyph_company_research_queue_idx').on(
      t.ownerId,
      t.status,
      t.createdAt,
    ),
    index('glyph_company_research_results_idx').on(t.companyId, t.completedAt),
    check(
      'glyph_company_research_status_check',
      sql`${t.status} in ('observed', 'pending', 'claimed', 'completed', 'failed')`,
    ),
    check(
      'glyph_company_research_attempts_check',
      sql`${t.attempts} between 0 and 5`,
    ),
    check(
      'glyph_company_research_claim_check',
      sql`${t.status} <> 'claimed' or (${t.claimId} is not null and ${t.claimExpiresAt} is not null)`,
    ),
    check(
      'glyph_company_research_complete_check',
      sql`${t.status} <> 'completed' or (${t.result} is not null and ${t.resultHash} is not null and ${t.completedAt} is not null)`,
    ),
  ],
);
export const insertCompanyResearchJobSchema = createInsertSchema(
  glyphCompanyResearchJobs,
);
export const insertCompanyResearchSettingsSchema = createInsertSchema(
  glyphCompanyResearchSettings,
);
