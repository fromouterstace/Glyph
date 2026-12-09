import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetCalendarAvailabilityQueryKey,
  useUpdateCalendarAvailability,
  type CalendarAvailability,
  type CalendarAvailabilityInput,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

function profileFrom(data: CalendarAvailability): CalendarAvailabilityInput {
  return {
    timezone: data.timezone,
    days: data.days,
    startTime: data.startTime,
    endTime: data.endTime,
    slotMinutes: data.slotMinutes,
  };
}

export function useCalendarAvailabilityEditor(
  data: CalendarAvailability,
  onMessage: (message: string | null) => void,
) {
  const cache = useQueryClient();
  const update = useUpdateCalendarAvailability();
  const [form, setForm] = useState(() => profileFrom(data));
  const [dirty, setDirty] = useState(false);

  const edit = (patch: Partial<CalendarAvailabilityInput>) => {
    setForm((value) => ({ ...value, ...patch }));
    setDirty(true);
  };
  const toggleDay = (day: number) => {
    const days = form.days.includes(day)
      ? form.days.filter((value) => value !== day)
      : [...form.days, day].sort((a, b) => a - b);
    if (days.length) edit({ days });
  };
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

  return { form, dirty, update, edit, toggleDay, save };
}
