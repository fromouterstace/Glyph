import { GlyphMark } from '@/components/bits';
import { bookingHeading } from '@/lib/public-calendar-booking';
import type { usePublicCalendarBooking } from '@/hooks/use-public-calendar-booking';
import { BookingContent } from './booking-content';

export function PublicCalendarBookingView({
  controller,
}: {
  controller: ReturnType<typeof usePublicCalendarBooking>;
}) {
  const {
    offer,
    loading,
    error,
    complete,
    booking,
    selected,
    setSelected,
    name,
    setName,
    email,
    setEmail,
    confirmed,
    setConfirmed,
    submitting,
    submit,
  } = controller;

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
