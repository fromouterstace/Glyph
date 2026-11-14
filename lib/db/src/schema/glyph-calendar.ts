import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  integer,
  jsonb,
  time,
  timestamp,
  check,
  index,
  uniqueIndex,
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

/** A short-lived bearer offer; booking data is retained, never physically deleted. */
export const glyphCalendarBookingOffers = pgTable(
  'glyph_calendar_booking_offers',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    timezone: text('timezone').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    offeredSlots: jsonb('offered_slots')
      .$type<{ start: string; end: string }[]>()
      .notNull(),
    state: text('state').notNull().default('open'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    bookedStart: timestamp('booked_start', { withTimezone: true }),
    bookedEnd: timestamp('booked_end', { withTimezone: true }),
    guestEmailHash: text('guest_email_hash'),
    googleEventId: text('google_event_id'),
    bookedAt: timestamp('booked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('glyph_calendar_booking_token_hash_idx').on(table.tokenHash),
    index('glyph_calendar_booking_owner_state_idx').on(
      table.ownerId,
      table.state,
      table.expiresAt,
    ),
    index('glyph_calendar_booking_owner_time_idx').on(
      table.ownerId,
      table.bookedStart,
      table.bookedEnd,
    ),
    check(
      'glyph_calendar_booking_duration_check',
      sql`${table.durationMinutes} between 15 and 240 and ${table.durationMinutes} % 15 = 0`,
    ),
    check(
      'glyph_calendar_booking_state_check',
      sql`${table.state} in ('open', 'booked', 'revoked')`,
    ),
    check(
      'glyph_calendar_booking_result_check',
      sql`(${table.state} = 'booked' and ${table.bookedStart} is not null and ${table.bookedEnd} is not null and ${table.guestEmailHash} is not null and ${table.googleEventId} is not null and ${table.bookedAt} is not null) or (${table.state} <> 'booked' and ${table.bookedStart} is null and ${table.bookedEnd} is null and ${table.guestEmailHash} is null and ${table.googleEventId} is null and ${table.bookedAt} is null)`,
    ),
    check(
      'glyph_calendar_booking_slots_check',
      sql`jsonb_typeof(${table.offeredSlots}) = 'array' and jsonb_array_length(${table.offeredSlots}) between 1 and 5 and ${table.expiresAt} > ${table.createdAt}`,
    ),
  ],
);
