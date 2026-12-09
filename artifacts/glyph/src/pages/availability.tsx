import { CalendarPanel } from '@/components/calendar-availability/panel';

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

export default CalendarAvailabilityPage;
