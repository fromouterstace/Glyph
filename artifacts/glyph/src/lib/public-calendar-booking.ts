import type {
  PublicCalendarBooking,
  PublicCalendarBookingResult,
} from '@workspace/api-client-react';

export const PUBLIC_BOOKING_DISPLAY_TIMEZONE = 'America/Los_Angeles';

export function bookingError(reason: unknown) {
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

export function bookingConfirmationText(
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

export function timeLabel(start: string, end: string, timezone: string) {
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

export function bookingHeading(
  booking: PublicCalendarBookingResult | null,
  offer: PublicCalendarBooking | null,
) {
  if (booking) return 'Meeting confirmed';
  return offer?.state === 'booked' ? 'Booking link used' : 'Choose a time';
}
