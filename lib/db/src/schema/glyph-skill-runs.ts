import {
  pgTable,
  text,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod/v4';

export const glyphSkillRuns = pgTable(
  'glyph_skill_runs',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    requestKey: text('request_key').notNull(),
    skillId: text('skill_id').notNull(),
    revision: text('revision').notNull(),
    prompt: text('prompt').notNull(),
    companyDomain: text('company_domain'),
    status: text('status').notNull().default('queued'),
    result: text('result'),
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
    uniqueIndex('glyph_skill_runs_request_idx').on(t.ownerId, t.requestKey),
    index('glyph_skill_runs_owner_idx').on(t.ownerId, t.createdAt),
    index('glyph_skill_runs_due_idx').on(t.status, t.nextAt),
  ],
);
export const insertSkillRunSchema = createInsertSchema(glyphSkillRuns).omit({
  id: true,
  ownerId: true,
});
export type SkillRunRow = typeof glyphSkillRuns.$inferSelect;
export type InsertSkillRun = z.infer<typeof insertSkillRunSchema>;
