export const bookingDisplayTimezone = 'America/Los_Angeles';

export const bookingTitle = (guestName: string) => `${guestName} - Frevana`;

export function bookingConfirmationText(input: {
  guestName: string;
  start: string;
  end: string;
}) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: bookingDisplayTimezone,
    dateStyle: 'full',
    timeStyle: 'long',
  });
  return [
    'Your meeting is confirmed.',
    '',
    bookingTitle(input.guestName),
    `Starts: ${format.format(new Date(input.start))}`,
    `Ends: ${format.format(new Date(input.end))}`,
    'Time zone: Pacific time (America/Los_Angeles; PST/PDT).',
    '',
    'A Google Calendar event has been created. This confirmation was addressed to both the organizer and the guest.',
  ].join('\n');
}
