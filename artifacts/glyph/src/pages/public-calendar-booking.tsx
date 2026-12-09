import { useEffect } from 'react';
import { useRoute } from 'wouter';
import { PublicCalendarBookingView } from '@/components/public-calendar-booking/booking-page-view';
import { usePublicCalendarBooking } from '@/hooks/use-public-calendar-booking';

export default function PublicCalendarBookingPage() {
  const [, params] = useRoute('/book/:token');
  const token = params?.token ?? '';
  return <BookingPage key={token} token={token} />;
}

function BookingPage({ token }: { token: string }) {
  useBookingPageMetadata();
  const controller = usePublicCalendarBooking(token);
  return <PublicCalendarBookingView controller={controller} />;
}

function useBookingPageMetadata() {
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
}
