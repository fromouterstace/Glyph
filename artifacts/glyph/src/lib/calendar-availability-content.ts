import type { CalendarSlots } from '@workspace/api-client-react';

export type CalendarBookingInsertion = {
  introduction: string;
  links: { label: string; url: string }[];
  closing: string;
  plainText: string;
};

export function localToday() {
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

export function displaySlot(iso: string, timezone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

function endTimeLabel(iso: string, timezone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function shareText(slots: CalendarSlots['slots'], timezone: string) {
  const lines = slots.map(
    (slot) =>
      `• ${displaySlot(slot.start, timezone)}–${endTimeLabel(slot.end, timezone)}`,
  );
  return `Here are a few times that work for me (${timezone}):\n${lines.join('\n')}\nLet me know which one suits you.`;
}

export function bookingInsertion(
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
      label: `${displaySlot(slot.start, timezone)}–${endTimeLabel(slot.end, timezone)} — Book this time`,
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

export function slotActionLabel(inserting: boolean, booking: boolean) {
  if (inserting)
    return booking ? 'Insert booking links' : 'Enable booking links first';
  return booking ? 'Copy booking links' : 'Copy suggestions';
}

export function calendarConnectionDescription(data: {
  calendarConnected: boolean;
  bookingConnected: boolean;
  connected: boolean;
  email?: string | null;
}) {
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
