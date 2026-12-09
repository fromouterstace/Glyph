import type { FormEvent } from 'react';
import type {
  PublicCalendarBooking,
  PublicCalendarBookingResult,
} from '@workspace/api-client-react';
import {
  bookingConfirmationText,
  timeLabel,
  PUBLIC_BOOKING_DISPLAY_TIMEZONE,
} from '@/lib/public-calendar-booking';

export function BookingContent({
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
          {timeLabel(
            booking.start,
            booking.end,
            PUBLIC_BOOKING_DISPLAY_TIMEZONE,
          )}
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
            <span>
              {timeLabel(slot.start, slot.end, PUBLIC_BOOKING_DISPLAY_TIMEZONE)}
            </span>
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
