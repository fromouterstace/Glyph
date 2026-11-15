import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAvailableSlots,
  calendarAvailabilityInput,
  calendarSearchInput,
  zonedInstant,
} from '../artifacts/api-server/src/lib/calendar-availability-core.ts';
import { calendarBookingOfferInput } from '../artifacts/api-server/src/lib/calendar-booking.ts';

const prefs = {
  timezone: 'America/Los_Angeles',
  days: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '10:00',
  slotMinutes: 30,
};
const search = {
  startDate: '2026-11-16',
  days: 1,
  durationMinutes: 30,
};

test('validates real dates, unique weekdays, hour order and IANA time zones', () => {
  assert.equal(calendarAvailabilityInput.safeParse(prefs).success, true);
  assert.equal(
    calendarAvailabilityInput.safeParse({ ...prefs, days: [1, 1] }).success,
    false,
  );
  assert.equal(
    calendarAvailabilityInput.safeParse({ ...prefs, endTime: '08:00' }).success,
    false,
  );
  assert.equal(
    calendarAvailabilityInput.safeParse({ ...prefs, timezone: 'Mars/Olympus' })
      .success,
    false,
  );
  assert.equal(
    calendarSearchInput.safeParse({ ...search, startDate: '2026-02-30' })
      .success,
    false,
  );
  assert.equal(
    calendarSearchInput.safeParse({ ...search, days: 15 }).success,
    false,
  );
  assert.equal(
    calendarSearchInput.safeParse({ ...search, durationMinutes: 17 }).success,
    false,
  );
});

test('booking offers require ordered, nonoverlapping slots of the requested length', () => {
  const valid = {
    ...search,
    slots: [
      { start: '2026-11-16T17:00:00.000Z', end: '2026-11-16T17:30:00.000Z' },
      { start: '2026-11-16T18:00:00.000Z', end: '2026-11-16T18:30:00.000Z' },
    ],
  };
  assert.equal(calendarBookingOfferInput.safeParse(valid).success, true);
  assert.equal(
    calendarBookingOfferInput.safeParse({
      ...valid,
      slots: [{ ...valid.slots[0], end: '2026-11-16T17:45:00.000Z' }],
    }).success,
    false,
  );
  assert.equal(
    calendarBookingOfferInput.safeParse({
      ...valid,
      slots: [valid.slots[0], { ...valid.slots[1], start: valid.slots[0].end }],
    }).success,
    false,
  );
  assert.equal(
    calendarBookingOfferInput.safeParse({
      ...valid,
      slots: [...valid.slots].reverse(),
    }).success,
    false,
  );
});

test('maps custom local hours through daylight-saving time', () => {
  assert.equal(
    zonedInstant('2026-11-16', '09:00', prefs.timezone)?.toISOString(),
    '2026-11-16T17:00:00.000Z',
  );
  assert.equal(
    zonedInstant('2026-03-09', '09:00', prefs.timezone)?.toISOString(),
    '2026-03-09T16:00:00.000Z',
  );
});

test('excludes busy overlaps, past times, and non-working days', () => {
  const slots = calculateAvailableSlots(
    prefs,
    search,
    [{ start: '2026-11-16T17:00:00Z', end: '2026-11-16T17:30:00Z' }],
    Date.parse('2026-11-16T16:00:00Z'),
  );
  assert.deepEqual(slots, [
    { start: '2026-11-16T17:30:00.000Z', end: '2026-11-16T18:00:00.000Z' },
  ]);
  assert.deepEqual(
    calculateAvailableSlots(
      prefs,
      { ...search, startDate: '2026-11-14' },
      [],
      Date.parse('2026-11-13T00:00:00Z'),
    ),
    [],
  );
});

test('caps suggestions and drops conflicts that overlap any part of a slot', () => {
  const broad = {
    ...prefs,
    days: [1, 2, 3, 4, 5],
    startTime: '00:00',
    endTime: '23:59',
  };
  const result = calculateAvailableSlots(
    broad,
    { ...search, days: 14, durationMinutes: 15 },
    [{ start: '2026-11-16T17:10:00Z', end: '2026-11-16T17:20:00Z' }],
    Date.parse('2026-11-15T00:00:00Z'),
  );
  assert.equal(result.length, 30);
  assert.ok(!result.some((slot) => slot.start === '2026-11-16T17:00:00.000Z'));
});
