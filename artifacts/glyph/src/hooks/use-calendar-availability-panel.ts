import { useState } from 'react';
import {
  beginCalendarBookingAuthorization,
  beginCalendarAuthorization,
  createCalendarBookingOffer,
  findCalendarSlots,
  useGetCalendarAvailability,
  type CalendarSlots,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import {
  bookingInsertion,
  localToday,
  shareText,
  type CalendarBookingInsertion,
} from '@/lib/calendar-availability-content';

function useCalendarAvailability() {
  return useGetCalendarAvailability({
    query: { staleTime: 30_000, retry: false },
  });
}

export function useCalendarAvailabilityPanel({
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
