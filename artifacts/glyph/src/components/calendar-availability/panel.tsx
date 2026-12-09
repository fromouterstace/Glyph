import type { CalendarBookingInsertion } from '@/lib/calendar-availability-content';
import { useCalendarAvailabilityPanel } from '@/hooks/use-calendar-availability-panel';
import { CalendarPanelView } from './panel-view';

export function CalendarPanel(props: {
  manage?: boolean;
  onInsert?: (insertion: CalendarBookingInsertion) => void;
}) {
  const controller = useCalendarAvailabilityPanel(props);
  const { status, data } = controller;
  if (status.isLoading)
    return (
      <p role="status" className="p-5 text-sm">
        Loading Calendar settings…
      </p>
    );
  if (status.isError)
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        Could not load Calendar settings. Refresh and try again.
      </p>
    );
  if (!data) return null;
  return <CalendarPanelView {...props} controller={{ ...controller, data }} />;
}
