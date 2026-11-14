import { eq } from 'drizzle-orm';
import { db, glyphCalendarAvailability } from '@workspace/db';
import { GmailAuthorizationError } from './gmail-oauth-config';
import { personalCalendarFreeBusy } from './gmail-oauth-transport';
import {
  calendarAvailabilityInput,
  calculateAvailableSlots,
  dateAtOffset,
  defaultAvailability,
  zonedInstant,
  type CalendarAvailabilityInput,
  type CalendarSearchInput,
  type BusyPeriod,
} from './calendar-availability-core';

export {
  calendarAvailabilityInput,
  calendarSearchInput,
} from './calendar-availability-core';

export async function availabilityFor(ownerId: string) {
  const [stored] = await db
    .select()
    .from(glyphCalendarAvailability)
    .where(eq(glyphCalendarAvailability.ownerId, ownerId));
  if (!stored) return defaultAvailability;
  const value = {
    timezone: stored.timezone,
    days: stored.days,
    startTime: stored.startTime.slice(0, 5),
    endTime: stored.endTime.slice(0, 5),
    slotMinutes: stored.slotMinutes,
  };
  const parsed = calendarAvailabilityInput.safeParse(value);
  if (!parsed.success)
    throw new GmailAuthorizationError(
      'Saved Calendar hours are invalid. Update your availability settings.',
      500,
    );
  return parsed.data;
}

export async function saveAvailability(
  ownerId: string,
  input: CalendarAvailabilityInput,
) {
  const value = {
    ...input,
    updatedAt: new Date(),
  };
  await db
    .insert(glyphCalendarAvailability)
    .values({ ownerId, ...value })
    .onConflictDoUpdate({
      target: glyphCalendarAvailability.ownerId,
      set: value,
    });
  return input;
}

type FreeBusyResult = {
  calendars?: Record<string, { busy?: BusyPeriod[]; errors?: unknown[] }>;
};

export async function findAvailableSlots(
  ownerId: string,
  input: CalendarSearchInput,
) {
  const prefs = await availabilityFor(ownerId);
  const firstDate = input.startDate;
  const lastDate = dateAtOffset(firstDate, input.days);
  const timeMin = zonedInstant(firstDate, '00:00', prefs.timezone);
  const timeMax = zonedInstant(lastDate, '00:00', prefs.timezone);
  if (!timeMin || !timeMax)
    throw new GmailAuthorizationError(
      'The selected date or time zone could not be resolved.',
      400,
    );
  const response = await personalCalendarFreeBusy(ownerId, {
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    items: [{ id: 'primary' }],
  });
  if (response.status === 401 || response.status === 403)
    throw new GmailAuthorizationError(
      'Google could not read free/busy data. Reconnect and approve Calendar availability access.',
      409,
    );
  if (!response.ok)
    throw new GmailAuthorizationError(
      'Google Calendar could not check availability. Try again.',
      response.status === 429 ? 429 : 502,
    );
  const result = (await response.json()) as FreeBusyResult;
  const calendar = result.calendars?.primary;
  if (!calendar || calendar.errors?.length)
    throw new GmailAuthorizationError(
      'Google did not return availability for the primary calendar.',
      502,
    );
  const busy = (calendar.busy ?? [])
    .map((period) => ({ start: period.start, end: period.end }))
    .filter(
      (period) =>
        Number.isFinite(Date.parse(period.start)) &&
        Number.isFinite(Date.parse(period.end)) &&
        Date.parse(period.end) > Date.parse(period.start),
    );
  return {
    timezone: prefs.timezone,
    slots: calculateAvailableSlots(prefs, input, busy, Date.now()),
  };
}
