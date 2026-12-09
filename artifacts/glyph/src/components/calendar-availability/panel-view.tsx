import { CalendarClock, Copy, Loader2, Plus } from 'lucide-react';
import type { CalendarAvailability } from '@workspace/api-client-react';
import { AvailabilityEditor } from '@/components/calendar-availability-editor';
import {
  displaySlot,
  slotActionLabel,
  type CalendarBookingInsertion,
} from '@/lib/calendar-availability-content';
import { CalendarConnection } from './connection-view';
import type { useCalendarAvailabilityPanel } from '@/hooks/use-calendar-availability-panel';

type PanelController = ReturnType<typeof useCalendarAvailabilityPanel> & {
  data: CalendarAvailability;
};

export function CalendarPanelView({
  manage = false,
  onInsert,
  controller,
}: {
  manage?: boolean;
  onInsert?: (insertion: CalendarBookingInsertion) => void;
  controller: PanelController;
}) {
  const {
    data,
    defaultDuration,
    message,
    setMessage,
    inserted,
    startDate,
    setStartDate,
    days,
    setDays,
    duration,
    setDuration,
    slots,
    selected,
    searching,
    connecting,
    bookingAuthorization,
    connect,
    enableBooking,
    search,
    choose,
    share,
  } = controller;

  return (
    <section className="space-y-5 border border-border bg-card p-5">
      <CalendarConnection
        data={data}
        connecting={connecting}
        bookingAuthorization={bookingAuthorization}
        onConnect={() => void connect()}
        onEnableBooking={() => void enableBooking()}
      />
      {manage && <AvailabilityEditor data={data} onMessage={setMessage} />}
      <div className="space-y-4 border-t border-border pt-5">
        <div>
          <h2 className="font-semibold">Find open times</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Only busy time ranges are read. Event titles, guests and
            descriptions are never fetched or shown.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="space-y-1 text-xs">
            <span>Starting date</span>
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="h-9 w-full rounded-sm border border-input bg-background px-2"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span>Search days</span>
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              className="h-9 w-full rounded-sm border border-input bg-background px-2"
            >
              {[3, 5, 7, 10, 14].map((count) => (
                <option key={count} value={count}>
                  {count} days
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span>Meeting length</span>
            <select
              value={duration ?? defaultDuration}
              onChange={(event) => setDuration(Number(event.target.value))}
              className="h-9 w-full rounded-sm border border-input bg-background px-2"
            >
              {[15, 30, 45, 60, 90, 120].map((value) => (
                <option key={value} value={value}>
                  {value} minutes
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!data.calendarConnected || searching}
            onClick={() => void search()}
            className="mt-auto inline-flex h-9 items-center justify-center gap-2 rounded-sm bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {searching ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CalendarClock className="size-4" />
            )}
            Find times
          </button>
        </div>
        {slots && (
          <div className="space-y-3" data-testid="calendar-slot-results">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {slots.slots.length
                  ? `${slots.slots.length} suggestions · ${slots.timezone}`
                  : 'No open times found in this range.'}
              </p>
              {!!slots.slots.length && (
                <button
                  type="button"
                  disabled={!selected.length}
                  onClick={() => void share()}
                  className="inline-flex items-center gap-1 rounded-sm border border-border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  {onInsert ? (
                    <Plus className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {slotActionLabel(!!onInsert, data.bookingConnected)}
                </button>
              )}
            </div>
            <div className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
              {slots.slots.map((slot) => (
                <label
                  key={slot.start}
                  className="flex items-center gap-2 border border-border px-2.5 py-2 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(slot.start)}
                    onChange={() => choose(slot.start)}
                    disabled={
                      !selected.includes(slot.start) && selected.length >= 5
                    }
                  />
                  {displaySlot(slot.start, slots.timezone)}–
                  {new Intl.DateTimeFormat(undefined, {
                    timeZone: slots.timezone,
                    hour: 'numeric',
                    minute: '2-digit',
                  }).format(new Date(slot.end))}
                </label>
              ))}
            </div>
          </div>
        )}
        {inserted && (
          <p role="status" className="text-xs text-accent-foreground">
            Selected times added to the draft.
          </p>
        )}
        {message && (
          <p role="status" className="text-xs text-muted-foreground">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
