import { useEffect, useState, type FormEvent } from 'react';
import {
  bookPublicCalendarTime,
  getPublicCalendarBooking,
  type PublicCalendarBooking,
  type PublicCalendarBookingResult,
} from '@workspace/api-client-react';
import { bookingError } from '@/lib/public-calendar-booking';

export function usePublicCalendarBooking(token: string) {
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

  return {
    offer,
    loading,
    error,
    complete: !!booking || offer?.state === 'booked',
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
  };
}
