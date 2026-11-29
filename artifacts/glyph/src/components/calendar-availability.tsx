import { useState } from 'react';
import {
  beginCalendarBookingAuthorization,
  beginCalendarAuthorization,
  createCalendarBookingOffer,
  findCalendarSlots,
  useGetCalendarAvailability,
  type CalendarAvailability,
  type CalendarSlots,
} from '@workspace/api-client-react';
import { CalendarClock, Copy, Loader2, Plus } from 'lucide-react';
import { errorText } from '@/lib/glyph';
import { AvailabilityEditor } from '@/components/calendar-availability-editor';

export type CalendarBookingInsertion = {
  introduction: string;
  links: { label: string; url: string }[];
  closing: string;
  plainText: string;
};

function localToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${value.year}-${value.month}-${value.day}`;
}

function displaySlot(iso: string, timezone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

function shareText(slots: CalendarSlots['slots'], timezone: string) {
  const lines = slots.map(
    (slot) =>
      `• ${displaySlot(slot.start, timezone)}–${new Intl.DateTimeFormat(
        undefined,
        { timeZone: timezone, hour: 'numeric', minute: '2-digit' },
      ).format(new Date(slot.end))}`,
  );
  return `Here are a few times that work for me (${timezone}):\n${lines.join('\n')}\nLet me know which one suits you.`;
}

function bookingInsertion(
  slots: CalendarSlots['slots'],
  timezone: string,
  bookingUrl: string,
): CalendarBookingInsertion {
  const base = new URL(bookingUrl);
  if (
    base.origin !== 'https://glyph.rocks' ||
    !/^\/book\/[A-Za-z0-9_-]{43}$/.test(base.pathname)
  )
    throw new Error('Glyph returned an untrusted booking link.');
  const links = slots.map((slot) => {
    const url = new URL(base);
    url.searchParams.set('slot', slot.start);
    return {
      label: `${displaySlot(slot.start, timezone)}–${new Intl.DateTimeFormat(
        undefined,
        { timeZone: timezone, hour: 'numeric', minute: '2-digit' },
      ).format(new Date(slot.end))} — Book this time`,
      url: url.toString(),
    };
  });
  const introduction = `Choose one of these times (${timezone}):`;
  const closing =
    'The meeting is booked and the invitation is sent only after you confirm your name and email. This link expires in 30 days.';
  return {
    introduction,
    links,
    closing,
    plainText: `${introduction}\n${links.map(({ label, url }) => `${label}: ${url}`).join('\n')}\n${closing}`,
  };
}

function useCalendarAvailability() {
  return useGetCalendarAvailability({
    query: { staleTime: 30_000, retry: false },
  });
}

export function CalendarAvailabilityPage() {
  const params = new URLSearchParams(window.location.search);
  const bookingOutcome = params.get('calendarBooking');
  const calendarOutcome = params.get('calendar');
  const authorizationMessage =
    bookingOutcome === 'denied' || calendarOutcome === 'denied'
      ? 'Google denied or blocked Calendar access. If you saw a 403 page, ask the Google OAuth project owner to add this account to the test-user list in Google Cloud, then retry.'
      : bookingOutcome === 'failed' || calendarOutcome === 'failed'
        ? 'Google Calendar authorization did not complete. Check the OAuth setup and Calendar API configuration, then retry.'
        : null;
  return (
    <div className="max-w-4xl space-y-6">
      <header className="space-y-1">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
          Calendar
        </p>
        <h1 className="font-display text-3xl font-bold">Share availability</h1>
        <p className="text-sm text-muted-foreground">
          Find open times that fit your custom hours, then copy or add them to
          an email draft.
        </p>
      </header>
      {authorizationMessage && (
        <p
          role="status"
          className="border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {authorizationMessage}
        </p>
      )}
      <CalendarPanel manage />
    </div>
  );
}

function useCalendarPanel({
  onInsert,
}: {
  manage?: boolean;
  onInsert?: (insertion: CalendarBookingInsertion) => void;
}) {
  const status = useCalendarAvailability();
  const data = status.data;
  const defaultDuration = data?.slotMinutes ?? 30;
  const [message, setMessage] = useState<string | null>(null);
  const [inserted, setInserted] = useState(false);
  const [startDate, setStartDate] = useState(localToday);
  const [days, setDays] = useState(7);
  const [duration, setDuration] = useState<number | null>(null);
  const [slots, setSlots] = useState<CalendarSlots | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [bookingAuthorization, setBookingAuthorization] = useState(false);
  const connect = async () => {
    if (connecting) return;
    setMessage(null);
    setConnecting(true);
    try {
      const result = await beginCalendarAuthorization();
      const target = new URL(result.authorizationUrl);
      if (target.origin !== 'https://accounts.google.com')
        throw new Error('Google authorization URL is not trusted.');
      window.location.assign(target.toString());
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setConnecting(false);
    }
  };
  const enableBooking = async () => {
    if (bookingAuthorization) return;
    setMessage(null);
    setBookingAuthorization(true);
    try {
      const result = await beginCalendarBookingAuthorization();
      const target = new URL(result.authorizationUrl);
      if (target.origin !== 'https://accounts.google.com')
        throw new Error('Google authorization URL is not trusted.');
      window.location.assign(target.toString());
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBookingAuthorization(false);
    }
  };
  const search = async () => {
    setMessage(null);
    setSlots(null);
    setSelected([]);
    setSearching(true);
    try {
      const result = await findCalendarSlots({
        startDate,
        days,
        durationMinutes: duration ?? defaultDuration,
      });
      setSlots(result);
      setSelected(result.slots.slice(0, 3).map((slot) => slot.start));
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setSearching(false);
    }
  };
  const choose = (start: string) =>
    setSelected((current) =>
      current.includes(start)
        ? current.filter((item) => item !== start)
        : current.length < 5
          ? [...current, start]
          : current,
    );
  const share = async () => {
    if (!slots) return;
    const selectedSlots = slots.slots.filter((slot) =>
      selected.includes(slot.start),
    );
    if (!selectedSlots.length) return;
    try {
      if (!data?.bookingConnected) {
        if (onInsert) {
          setMessage('Enable booking links before inserting clickable times.');
          return;
        }
        await navigator.clipboard.writeText(
          shareText(selectedSlots, slots.timezone),
        );
        setMessage('Suggestions copied. They do not reserve or book a time.');
        return;
      }
      if (window.location.hostname.endsWith('.replit.dev')) {
        setMessage(
          'Booking links can only be created in published Glyph on glyph.rocks. Preview uses separate data.',
        );
        return;
      }
      const durationMinutes = duration ?? defaultDuration;
      const offer = await createCalendarBookingOffer({
        startDate,
        days,
        durationMinutes,
        slots: selectedSlots,
      });
      const insertion = bookingInsertion(
        selectedSlots,
        slots.timezone,
        offer.bookingUrl,
      );
      if (onInsert) {
        onInsert(insertion);
        setInserted(true);
        return;
      }
      await navigator.clipboard.writeText(insertion.plainText);
      setMessage('Clickable booking links copied.');
    } catch {
      setMessage(
        'Could not create or copy the booking link. Refresh availability and try again.',
      );
    }
  };
  return {
    status,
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
  };
}

export function CalendarPanel(props: {
  manage?: boolean;
  onInsert?: (insertion: CalendarBookingInsertion) => void;
}) {
  const controller = useCalendarPanel(props);
  const { status, data } = controller;
  if (status.isLoading)
    return (
      <p role="status" className="p-5 text-sm">
        Loading Calendar settings…
      </p>
    );
  if (status.isError)
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        Could not load Calendar settings. Refresh and try again.
      </p>
    );
  if (!data) return null;
  return (
    <CalendarPanelContent {...props} controller={{ ...controller, data }} />
  );
}

function CalendarPanelContent({
  manage = false,
  onInsert,
  controller,
}: {
  manage?: boolean;
  onInsert?: (insertion: CalendarBookingInsertion) => void;
  controller: ReturnType<typeof useCalendarPanel> & {
    data: CalendarAvailability;
  };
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

function CalendarConnection({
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

function slotActionLabel(inserting: boolean, booking: boolean) {
  if (inserting)
    return booking ? 'Insert booking links' : 'Enable booking links first';
  return booking ? 'Copy booking links' : 'Copy suggestions';
}

function calendarConnectionDescription(data: CalendarAvailability) {
  if (data.calendarConnected) {
    const email = data.email ? ` · ${data.email}` : '';
    return data.bookingConnected
      ? `Calendar booking is enabled${email}. Invites are sent only after a recipient confirms.`
      : `Free/busy permission approved${email}.`;
  }
  return data.connected
    ? 'Reconnect to approve Calendar free/busy access.'
    : 'Connect your Google account to check for conflicts.';
}
