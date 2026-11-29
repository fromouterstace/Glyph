import { useEffect, useState, type FormEvent } from 'react';
import { useRoute } from 'wouter';
import {
  bookPublicCalendarTime,
  getPublicCalendarBooking,
  type PublicCalendarBooking,
  type PublicCalendarBookingResult,
} from '@workspace/api-client-react';
import { GlyphMark } from '@/components/bits';
const displayTimezone = 'America/Los_Angeles';

function bookingError(reason: unknown) {
  const data = (reason as { data?: unknown } | null)?.data;
  if (data && typeof data === 'object' && 'error' in data) {
    const message = data.error;
    if (
      typeof message === 'string' &&
      message.length <= 500 &&
      !/[<>]/.test(message)
    )
      return message;
  }
  return 'Could not load or confirm this booking. Please try again or ask the sender for a fresh link.';
}

function BookingContent({
  offer,
  loading,
  error,
  complete,
  booking,
  selected,
  onSelect,
  name,
  onName,
  email,
  onEmail,
  confirmed,
  onConfirm,
  submitting,
  onSubmit,
}: {
  offer: PublicCalendarBooking | null;
  loading: boolean;
  error: string;
  complete: boolean;
  booking: PublicCalendarBookingResult | null;
  selected: string;
  onSelect: (value: string) => void;
  name: string;
  onName: (value: string) => void;
  email: string;
  onEmail: (value: string) => void;
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  if (loading)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading available times…
      </p>
    );
  if (error && !offer)
    return (
      <p
        role="alert"
        className="rounded-sm border border-destructive/30 bg-destructive/5 p-4 text-sm"
      >
        {error}
      </p>
    );
  if (booking)
    return (
      <div
        role="status"
        className="rounded-sm border border-border bg-muted/50 p-5"
      >
        <h2 className="font-semibold">Your meeting is booked.</h2>
        <p className="mt-2 text-sm">
          {timeLabel(booking.start, booking.end, displayTimezone)}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {bookingConfirmationText(booking.confirmationStatus)}
        </p>
      </div>
    );
  if (complete)
    return (
      <div
        role="status"
        className="rounded-sm border border-border bg-muted/50 p-5"
      >
        <h2 className="font-semibold">This booking link has been used.</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          No other time can be booked from it. Ask the sender for another link
          if needed.
        </p>
      </div>
    );
  if (!offer?.slots.length)
    return (
      <div
        role="status"
        className="rounded-sm border border-border bg-muted/50 p-5"
      >
        <h2 className="font-semibold">
          No times are available from this link.
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Ask the sender to share a fresh set of times.
        </p>
      </div>
    );

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">
          Select one available time
        </legend>
        {offer.slots.map((slot) => (
          <label
            key={slot.start}
            className="flex cursor-pointer items-start gap-3 rounded-sm border border-border p-3 text-sm hover:border-primary/60"
          >
            <input
              type="radio"
              name="booking-time"
              value={slot.start}
              checked={selected === slot.start}
              onChange={() => onSelect(slot.start)}
              className="mt-1 accent-primary"
            />
            <span>{timeLabel(slot.start, slot.end, displayTimezone)}</span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium">
          Your name
          <input
            autoComplete="name"
            required
            maxLength={120}
            value={name}
            onChange={(event) => onName(event.target.value)}
            className="w-full rounded-sm border border-input bg-background px-3 py-2 font-normal"
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Your email
          <input
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => onEmail(event.target.value)}
            className="w-full rounded-sm border border-input bg-background px-3 py-2 font-normal"
          />
        </label>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        The meeting is booked only after you confirm. Google Calendar will email
        the invitation to the address above. Glyph will also queue a
        confirmation email to you and the organizer. Anyone with this link can
        book one meeting; the link expires{' '}
        {offer.expiresAt
          ? new Date(offer.expiresAt).toLocaleDateString()
          : 'in 30 days'}
        .
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          required
          checked={confirmed}
          onChange={(event) => onConfirm(event.target.checked)}
          className="mt-1 accent-primary"
        />
        <span>I want to book this time and receive a Calendar invitation.</span>
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <BookingSubmit
        selected={selected}
        confirmed={confirmed}
        submitting={submitting}
      />
    </form>
  );
}

function bookingConfirmationText(
  status: PublicCalendarBookingResult['confirmationStatus'],
) {
  if (status === 'sent')
    return 'Confirmation email sent to you and the organizer.';
  if (['pending', 'sending'].includes(status ?? ''))
    return 'Confirmation email is queued for you and the organizer.';
  return status === 'uncertain'
    ? 'The meeting is booked, but email delivery could not be confirmed. Check your calendar or contact the organizer; do not book again.'
    : 'Check your Calendar invitation for the meeting details.';
}

function BookingSubmit({
  selected,
  confirmed,
  submitting,
}: {
  selected: string;
  confirmed: boolean;
  submitting: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={!selected || !confirmed || submitting}
      className="w-full rounded-sm bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"
    >
      {submitting ? 'Checking calendar…' : 'Confirm time and send invitation'}
    </button>
  );
}

function timeLabel(start: string, end: string, timezone: string) {
  const date = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date(start));
  const time = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return `${date}, ${time.format(new Date(start))}–${time.format(new Date(end))}`;
}

export default function PublicCalendarBookingPage() {
  const [, params] = useRoute('/book/:token');
  const token = params?.token ?? '';
  return <BookingPage key={token} token={token} />;
}

function BookingPage({ token }: { token: string }) {
  const initialSlot =
    new URLSearchParams(window.location.search).get('slot') ?? '';
  const [loaded, setLoaded] = useState<{
    token: string;
    offer: PublicCalendarBooking;
  } | null>(null);
  const [pageError, setPageError] = useState<{
    token: string;
    message: string;
  } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [selected, setSelected] = useState(initialSlot);
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<PublicCalendarBookingResult | null>(
    null,
  );
  const confirmationStatus = booking?.confirmationStatus;
  useEffect(() => {
    if (!['pending', 'sending'].includes(confirmationStatus ?? '')) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let attempts = 0;
    async function refreshConfirmation() {
      try {
        const latest = await getPublicCalendarBooking(token, {
          signal: controller.signal,
        });
        if (!stopped && latest.confirmationStatus)
          setBooking((current) =>
            current
              ? { ...current, confirmationStatus: latest.confirmationStatus }
              : current,
          );
      } catch {
        // A status read cannot undo a confirmed meeting or trigger another send.
      } finally {
        if (!stopped && ++attempts < 12)
          timer = setTimeout(() => {
            void refreshConfirmation();
          }, 5_000);
      }
    }
    timer = setTimeout(() => {
      void refreshConfirmation();
    }, 2_500);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, confirmationStatus]);
  const offer = loaded?.token === token ? loaded.offer : null;
  const error = pageError?.token === token ? pageError.message : '';
  const loading = !offer && !error;

  useEffect(() => {
    let active = true;
    getPublicCalendarBooking(token)
      .then((result) => {
        if (!active) return;
        setLoaded({ token, offer: result });
        setSelected((current) =>
          result.slots.some((slot) => slot.start === current)
            ? current
            : (result.slots[0]?.start ?? ''),
        );
      })
      .catch((reason: unknown) => {
        if (active) setPageError({ token, message: bookingError(reason) });
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Book a meeting · Glyph';
    const updateMeta = (name: string, content: string) => {
      const existing = document.querySelector<HTMLMetaElement>(
        `meta[name="${name}"]`,
      );
      const meta = existing ?? document.createElement('meta');
      const previous = meta.content;
      meta.name = name;
      meta.content = content;
      if (!existing) document.head.append(meta);
      return () => {
        if (existing) existing.content = previous;
        else meta.remove();
      };
    };
    const restoreReferrer = updateMeta('referrer', 'no-referrer');
    const restoreRobots = updateMeta('robots', 'noindex, nofollow');
    return () => {
      document.title = previousTitle;
      restoreReferrer();
      restoreRobots();
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !confirmed || !name.trim() || !email.trim() || submitting)
      return;
    setSubmitting(true);
    setPageError(null);
    try {
      const result = await bookPublicCalendarTime(token, {
        start: selected,
        guestName: name.trim(),
        guestEmail: email.trim(),
        confirm: true,
      });
      setBooking(result);
    } catch (reason) {
      setPageError({ token, message: bookingError(reason) });
    } finally {
      setSubmitting(false);
    }
  }

  const complete = !!booking || offer?.state === 'booked';
  return (
    <main className="grain grid min-h-[100dvh] place-items-center bg-background px-4 py-10 text-foreground">
      <section className="w-full max-w-xl overflow-hidden rounded-md border border-border bg-card shadow-[0_20px_60px_-30px_hsl(203_32%_13%/0.4)]">
        <header className="flex items-center gap-3 border-b border-border bg-sidebar px-6 py-5 text-sidebar-foreground">
          <GlyphMark live />
          <span className="font-display text-xl font-extrabold">glyph</span>
          <span className="ml-auto text-[10px] font-semibold uppercase tracking-[0.2em] text-sidebar-foreground/65">
            Calendar
          </span>
        </header>
        <div className="space-y-5 p-6 sm:p-8">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-primary">
              Book a meeting
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold">
              {bookingHeading(booking, offer)}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Times are shown in Pacific time (PST/PDT). The sender’s calendar
              is checked again when you confirm.
            </p>
          </div>

          <BookingContent
            offer={offer}
            loading={loading}
            error={error}
            complete={complete}
            booking={booking}
            selected={selected}
            onSelect={setSelected}
            name={name}
            onName={setName}
            email={email}
            onEmail={setEmail}
            confirmed={confirmed}
            onConfirm={setConfirmed}
            submitting={submitting}
            onSubmit={(event) => {
              void submit(event);
            }}
          />
        </div>
      </section>
    </main>
  );
}

function bookingHeading(
  booking: PublicCalendarBookingResult | null,
  offer: PublicCalendarBooking | null,
) {
  if (booking) return 'Meeting confirmed';
  return offer?.state === 'booked' ? 'Booking link used' : 'Choose a time';
}
