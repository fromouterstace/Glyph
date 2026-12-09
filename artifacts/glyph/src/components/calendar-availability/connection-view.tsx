import type { CalendarAvailability } from '@workspace/api-client-react';
import { calendarConnectionDescription } from '@/lib/calendar-availability-content';

export function CalendarConnection({
  data,
  connecting,
  bookingAuthorization,
  onConnect,
  onEnableBooking,
}: {
  data: CalendarAvailability;
  connecting: boolean;
  bookingAuthorization: boolean;
  onConnect: () => void;
  onEnableBooking: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-semibold">Google Calendar</h2>
        <p className="text-xs text-muted-foreground">
          {calendarConnectionDescription(data)}
        </p>
        {data.calendarConnected && !data.bookingConnected && (
          <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-muted-foreground">
            Google’s booking permission can create, change, or delete events on
            calendars you own. Glyph uses it only to create one meeting on your
            primary calendar after the recipient confirms.
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onConnect}
        disabled={connecting}
        className="rounded-sm bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
      >
        {connecting
          ? 'Opening Google…'
          : data.calendarConnected
            ? 'Reconnect Calendar'
            : data.connected
              ? 'Approve Calendar access'
              : 'Connect Google Calendar'}
      </button>
      {data.calendarConnected && !data.bookingConnected && (
        <button
          type="button"
          onClick={onEnableBooking}
          disabled={bookingAuthorization}
          className="rounded-sm border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50"
        >
          {bookingAuthorization ? 'Opening Google…' : 'Enable booking links'}
        </button>
      )}
    </div>
  );
}
