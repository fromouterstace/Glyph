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
      'glyph_calendar_days_unique_check',
      sql.join(
        Array.from(
          { length: 7 },
          (_, index) =>
            sql`cardinality(array_positions(${table.days}, ${sql.raw(String(index + 1))})) <= 1`,
        ),
        sql` and `,
      ),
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
  (table) => {
    const slots = table.offeredSlots;
    const slot = (index: number) =>
      sql`(${slots} -> ${sql.raw(String(index))})`;
    const slotStart = (index: number) => sql`(${slot(index)} ->> 'start')`;
    const slotEnd = (index: number) => sql`(${slot(index)} ->> 'end')`;
    const utcTimestampPattern = sql.raw(
      "'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'",
    );
    const offeredSlotsAreValid = Array.from({ length: 5 }, (_, index) => {
      const value = slot(index);
      const start = slotStart(index);
      const end = slotEnd(index);
      return sql`CASE
        WHEN jsonb_array_length(${slots}) > ${sql.raw(String(index))} THEN COALESCE(
          jsonb_typeof(${value}) = 'object'
          AND jsonb_typeof(${value} -> 'start') = 'string'
          AND jsonb_typeof(${value} -> 'end') = 'string'
          AND ${start} ~ ${utcTimestampPattern}
          AND ${end} ~ ${utcTimestampPattern}
          AND (${end})::timestamptz - (${start})::timestamptz = ${table.durationMinutes} * interval '1 minute',
          false
        )
        ELSE true
      END`;
    });
    const slotInstants = (key: 'start' | 'end') =>
      sql.join(
        Array.from(
          { length: 5 },
          (_, index) => sql`CASE
            WHEN jsonb_array_length(${slots}) > ${sql.raw(String(index))}
              THEN (${key === 'start' ? slotStart(index) : slotEnd(index)})::timestamptz
            ELSE NULL::timestamptz
          END`,
        ),
        sql`, `,
      );

    return [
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
      check(
        'glyph_calendar_booking_slots_semantics_check',
        sql`(CASE
          WHEN jsonb_typeof(${slots}) = 'array' THEN
            jsonb_array_length(${slots}) between 1 and 5
            AND (${sql.join(offeredSlotsAreValid, sql` AND `)})
            AND (
              ${table.state} <> 'booked'
              OR COALESCE(
                ${table.bookedStart} = ANY(ARRAY[${slotInstants('start')}])
                AND ${table.bookedEnd} = ANY(ARRAY[${slotInstants('end')}])
                AND ${table.bookedEnd} - ${table.bookedStart} = ${table.durationMinutes} * interval '1 minute',
                false
              )
            )
          ELSE false
        END) IS TRUE`,
      ),
    ];
  },
);
