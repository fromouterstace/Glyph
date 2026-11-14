import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetCalendarAvailabilityQueryKey,
  useUpdateCalendarAvailability,
  type CalendarAvailability,
  type CalendarAvailabilityInput,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

const weekdayLabels = [
  ['Mon', 1],
  ['Tue', 2],
  ['Wed', 3],
  ['Thu', 4],
  ['Fri', 5],
  ['Sat', 6],
  ['Sun', 7],
] as const;

export function AvailabilityEditor({
  data,
  onMessage,
}: {
  data: CalendarAvailability;
  onMessage: (message: string | null) => void;
}) {
  const cache = useQueryClient();
  const update = useUpdateCalendarAvailability();
  const [form, setForm] = useState(() => profileFrom(data));
  const [dirty, setDirty] = useState(false);
  const save = async () => {
    onMessage(null);
    try {
      await update.mutateAsync({ data: form });
      setDirty(false);
      await cache.invalidateQueries({
        queryKey: getGetCalendarAvailabilityQueryKey(),
      });
      onMessage('Custom hours saved.');
    } catch (error) {
      onMessage(errorText(error));
    }
  };
  return (
    <div className="space-y-4 border-t border-border pt-5">
      <div>
        <h2 className="font-semibold">Custom weekly hours</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Suggestions are limited to these hours and exclude calendar conflicts.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-xs">
          <span>Time zone</span>
          <input
            value={form.timezone}
            maxLength={100}
            onChange={(event) =>
              edit(setForm, setDirty, { timezone: event.target.value })
            }
            placeholder="America/Los_Angeles"
            className="h-9 w-full rounded-sm border border-input bg-background px-2"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span>Available from</span>
          <input
            type="time"
            value={form.startTime}
            onChange={(event) =>
              edit(setForm, setDirty, { startTime: event.target.value })
            }
            className="h-9 w-full rounded-sm border border-input bg-background px-2"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span>Available until</span>
          <input
            type="time"
            value={form.endTime}
            onChange={(event) =>
              edit(setForm, setDirty, { endTime: event.target.value })
            }
            className="h-9 w-full rounded-sm border border-input bg-background px-2"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 w-full text-xs">Available weekdays</legend>
          {weekdayLabels.map(([label, day]) => (
            <label
              key={day}
              className="inline-flex items-center gap-1.5 text-xs"
            >
              <input
                type="checkbox"
                checked={form.days.includes(day)}
                onChange={() => toggleDay(form, day, setForm, setDirty)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <label className="space-y-1 text-xs">
          <span>Default meeting length</span>
          <select
            value={form.slotMinutes}
            onChange={(event) =>
              edit(setForm, setDirty, {
                slotMinutes: Number(
                  event.target.value,
                ) as CalendarAvailabilityInput['slotMinutes'],
              })
            }
            className="h-9 rounded-sm border border-input bg-background px-2"
          >
            {[15, 30, 45, 60, 90, 120].map((value) => (
              <option key={value} value={value}>
                {value} minutes
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        type="button"
        disabled={!dirty || update.isPending}
        onClick={() => void save()}
        className="rounded-sm border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50"
      >
        {update.isPending ? 'Saving…' : 'Save custom hours'}
      </button>
    </div>
  );
}

function profileFrom(data: CalendarAvailability): CalendarAvailabilityInput {
  return {
    timezone: data.timezone,
    days: data.days,
    startTime: data.startTime,
    endTime: data.endTime,
    slotMinutes: data.slotMinutes,
  };
}

function edit(
  setForm: React.Dispatch<React.SetStateAction<CalendarAvailabilityInput>>,
  setDirty: (dirty: boolean) => void,
  patch: Partial<CalendarAvailabilityInput>,
) {
  setForm((value) => ({ ...value, ...patch }));
  setDirty(true);
}

function toggleDay(
  form: CalendarAvailabilityInput,
  day: number,
  setForm: React.Dispatch<React.SetStateAction<CalendarAvailabilityInput>>,
  setDirty: (dirty: boolean) => void,
) {
  const days = form.days.includes(day)
    ? form.days.filter((value) => value !== day)
    : [...form.days, day].sort((a, b) => a - b);
  if (!days.length) return;
  edit(setForm, setDirty, { days });
}
