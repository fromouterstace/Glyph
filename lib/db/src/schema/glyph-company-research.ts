import {
  pgTable,
  text,
  boolean,
  timestamp,
  integer,
  jsonb,
  primaryKey,
  index,
} from 'drizzle-orm/pg-core';

export const glyphCompanyMonitoring = pgTable(
  'glyph_company_monitoring',
  {
    ownerId: text('owner_id').notNull(),
    domain: text('domain').notNull(),
    enabled: boolean('enabled').notNull().default(false),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.domain] }),
    index('glyph_company_monitoring_due_idx').on(t.enabled, t.nextAt),
  ],
);

export const glyphCompanyResearch = pgTable(
  'glyph_company_research',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    domain: text('domain').notNull(),
    status: text('status').notNull().default('queued'),
    signals: jsonb('signals').$type<unknown[]>().notNull().default([]),
    evidence: text('evidence'),
    automation: boolean('automation').notNull().default(false),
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
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    index('glyph_company_research_due_idx').on(t.status, t.nextAt),
    index('glyph_company_research_owner_idx').on(
      t.ownerId,
      t.domain,
      t.createdAt,
    ),
  ],
);
