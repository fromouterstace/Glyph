import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  integer,
  time,
  timestamp,
  check,
} from 'drizzle-orm/pg-core';

/** Owner-specific weekly hours used only to filter Google free/busy results. */
export const glyphCalendarAvailability = pgTable(
  'glyph_calendar_availability',
  {
    ownerId: text('owner_id').primaryKey(),
    timezone: text('timezone').notNull().default('UTC'),
    days: integer('days').array().notNull().default([1, 2, 3, 4, 5]),
    startTime: time('start_time').notNull().default('09:00'),
    endTime: time('end_time').notNull().default('17:00'),
    slotMinutes: integer('slot_minutes').notNull().default(30),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'glyph_calendar_days_check',
      sql`cardinality(${table.days}) between 1 and 7 and ${table.days} <@ ARRAY[1,2,3,4,5,6,7]::integer[]`,
    ),
    check(
      'glyph_calendar_hours_check',
      sql`${table.startTime} < ${table.endTime}`,
    ),
    check(
      'glyph_calendar_slot_check',
      sql`${table.slotMinutes} in (15, 30, 45, 60, 90, 120)`,
    ),
  ],
);
