import { z } from 'zod';

export const calendarAvailabilityInput = z
  .object({
    timezone: z.string().min(1).max(100),
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    slotMinutes: z.union([
      z.literal(15),
      z.literal(30),
      z.literal(45),
      z.literal(60),
      z.literal(90),
      z.literal(120),
    ]),
  })
  .refine((value) => value.startTime < value.endTime, {
    message: 'End time must be after start time.',
    path: ['endTime'],
  })
  .refine((value) => new Set(value.days).size === value.days.length, {
    message: 'Choose each weekday only once.',
    path: ['days'],
  })
  .refine(
    (value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value.timezone });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Choose a valid time zone.', path: ['timezone'] },
  );

export const calendarSearchInput = z
  .object({
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((value) => {
        const [year, month, day] = value.split('-').map(Number);
        return (
          new Date(Date.UTC(year, month - 1, day))
            .toISOString()
            .slice(0, 10) === value
        );
      }),
    days: z.number().int().min(1).max(14),
    durationMinutes: z.number().int().min(15).max(240),
  })
  .refine((value) => value.durationMinutes % 15 === 0, {
    message: 'Meeting length must use a 15-minute increment.',
    path: ['durationMinutes'],
  });

export type CalendarAvailabilityInput = z.infer<
  typeof calendarAvailabilityInput
>;
export type CalendarSearchInput = z.infer<typeof calendarSearchInput>;
export type BusyPeriod = { start: string; end: string };

export const defaultAvailability: CalendarAvailabilityInput = {
  timezone: 'America/Los_Angeles',
  days: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '17:00',
  slotMinutes: 30,
};

export function dateAtOffset(date: string, offset: number) {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + offset));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

function weekday(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
}

/** Converts a local wall-clock time into an instant, including DST offsets. */
export function zonedInstant(date: string, time: string, timezone: string) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (let i = 0; i < 4; i++) {
    const parts = format.formatToParts(new Date(guess));
    const field = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value);
    const local = Date.UTC(
      field('year'),
      field('month') - 1,
      field('day'),
      field('hour'),
      field('minute'),
    );
    const delta = target - local;
    if (!delta) return new Date(guess);
    guess += delta;
  }
  return null;
}

export function calculateAvailableSlots(
  prefs: CalendarAvailabilityInput,
  input: CalendarSearchInput,
  busy: BusyPeriod[],
  now: number,
) {
  const slots: { start: string; end: string }[] = [];
  for (let offset = 0; offset < input.days; offset++) {
    const date = dateAtOffset(input.startDate, offset);
    if (!prefs.days.includes(weekday(date))) continue;
    const start = zonedInstant(date, prefs.startTime, prefs.timezone);
    const finish = zonedInstant(date, prefs.endTime, prefs.timezone);
    if (!start || !finish) continue;
    const workStart = start.getTime();
    const workEnd = finish.getTime();
    const duration = input.durationMinutes * 60_000;
    for (
      let cursor = workStart;
      cursor + duration <= workEnd;
      cursor += duration
    ) {
      const end = cursor + duration;
      if (
        cursor <= now ||
        busy.some(
          (period) =>
            cursor < Date.parse(period.end) && end > Date.parse(period.start),
        )
      )
        continue;
      slots.push({
        start: new Date(cursor).toISOString(),
        end: new Date(end).toISOString(),
      });
      if (slots.length === 30) return slots;
    }
  }
  return slots;
}
