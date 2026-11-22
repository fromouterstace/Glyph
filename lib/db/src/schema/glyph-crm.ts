import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  primaryKey,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';
import { glyphContacts } from './glyph-contacts';

/** Optional manual decisions; automatic stages are derived from retained evidence. */
export const glyphCrmRecords = pgTable(
  'glyph_crm_records',
  {
    ownerId: text('owner_id').notNull(),
    contactEmail: text('contact_email').notNull(),
    stage: text('stage'),
    closedOutcome: text('closed_outcome'),
    notes: text('notes').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.contactEmail] }),
    foreignKey({
      columns: [t.ownerId, t.contactEmail],
      foreignColumns: [glyphContacts.ownerId, glyphContacts.email],
    }),
    check(
      'glyph_crm_stage_check',
      sql`${t.stage} is null or ${t.stage} in ('GTM Lead', 'GTM Qualified Lead', 'Sales Lead', 'Sales Qualified Lead', 'Sales Opportunity', 'Sales Qualified Opportunity', 'Closed Opportunity', 'Sales Opportunity Nurture', 'Sales Opportunity Ghost', 'GTM Nurture', 'Marketing Qualified Lead', 'Marketing Qualified Opportunity', 'Marketing Lead', 'Marketing Opportunity')`,
    ),
    check(
      'glyph_crm_outcome_check',
      sql`(${t.stage} is not distinct from 'Closed Opportunity' and ${t.closedOutcome} in ('Lost', 'Won') and ${t.closedOutcome} is not null) or (${t.stage} is distinct from 'Closed Opportunity' and ${t.closedOutcome} is null)`,
    ),
    check('glyph_crm_notes_check', sql`length(${t.notes}) <= 10000`),
  ],
);
