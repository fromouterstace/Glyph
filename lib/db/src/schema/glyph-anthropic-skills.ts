import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const glyphAnthropicSkillRuns = pgTable(
  'glyph_anthropic_skill_runs',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    plugin: text('plugin').notNull(),
    skillId: text('skill_id').notNull(),
    skillName: text('skill_name').notNull(),
    status: text('status').notNull().default('running'),
    result: text('result'),
    failureCode: text('failure_code'),
    sourceCommit: text('source_commit').notNull(),
    sourceFiles: text('source_files')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('glyph_anthropic_skill_runs_owner_created_idx').on(
      t.ownerId,
      t.createdAt,
    ),
    index('glyph_anthropic_skill_runs_owner_started_idx').on(
      t.ownerId,
      t.startedAt,
    ),
    check(
      'glyph_anthropic_skill_runs_status_check',
      sql`${t.status} in ('running','completed','failed')`,
    ),
    check(
      'glyph_anthropic_skill_runs_result_check',
      sql`(${t.status} = 'completed' and ${t.result} is not null and ${t.failureCode} is null) or (${t.status} = 'running' and ${t.result} is null and ${t.failureCode} is null) or (${t.status} = 'failed' and ${t.result} is null and ${t.failureCode} is not null)`,
    ),
  ],
);
