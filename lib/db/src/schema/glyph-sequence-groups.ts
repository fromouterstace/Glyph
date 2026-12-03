import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  integer,
  unique,
  primaryKey,
  index,
  uniqueIndex,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { glyphSequences } from './glyph-sequences';

// Reporting-only associations. Workers never join or update these tables.
export const glyphSequenceGroups = pgTable(
  'glyph_sequence_groups',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('glyph_sequence_groups_owner_key').on(t.ownerId, t.id),
    index('glyph_sequence_groups_owner_idx').on(t.ownerId, t.createdAt),
    check('glyph_sequence_groups_revision_check', sql`${t.revision} > 0`),
    check(
      'glyph_sequence_groups_name_check',
      sql`length(btrim(${t.name})) between 1 and 120`,
    ),
  ],
);

export const glyphSequenceGroupMembers = pgTable(
  'glyph_sequence_group_members',
  {
    ownerId: text('owner_id').notNull(),
    groupId: text('group_id').notNull(),
    sequenceId: text('sequence_id').notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({
      name: 'glyph_sequence_group_members_pk',
      columns: [t.ownerId, t.groupId, t.sequenceId],
    }),
    uniqueIndex('glyph_sequence_group_members_active_idx')
      .on(t.ownerId, t.sequenceId)
      .where(sql`${t.removedAt} is null`),
    foreignKey({
      name: 'glyph_sequence_group_members_group_fk',
      columns: [t.ownerId, t.groupId],
      foreignColumns: [glyphSequenceGroups.ownerId, glyphSequenceGroups.id],
    }),
    foreignKey({
      name: 'glyph_sequence_group_members_sequence_fk',
      columns: [t.ownerId, t.sequenceId],
      foreignColumns: [glyphSequences.ownerId, glyphSequences.id],
    }),
  ],
);
export const insertSequenceGroupSchema =
  createInsertSchema(glyphSequenceGroups);
export const insertSequenceGroupMemberSchema = createInsertSchema(
  glyphSequenceGroupMembers,
);
