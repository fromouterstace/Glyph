import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
}));
vi.mock('@workspace/api-client-react', async (original) => ({
  ...(await original<object>()),
  getGetCalendarAvailabilityQueryKey: () => [
    '/api/glyph/calendar/availability',
  ],
  useGetCalendarAvailability: () => ({
    data: {
      connected: true,
      email: 'owner@example.com',
      calendarConnected: true,
      readOnly: false,
      timezone: 'America/Los_Angeles',
      days: [1, 2, 3, 4, 5],
      startTime: '09:00',
      endTime: '17:00',
      slotMinutes: 30,
    },
    isLoading: false,
    isError: false,
  }),
  useUpdateCalendarAvailability: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  findCalendarSlots: mocks.find,
  beginCalendarAuthorization: vi.fn(),
}));

import { CalendarPanel } from '@/components/calendar-availability';
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('finds owner free/busy slots and inserts selected local-time options in the draft', async () => {
  const onInsert = vi.fn();
  mocks.find.mockResolvedValue({
    timezone: 'America/Los_Angeles',
    slots: [
      { start: '2026-11-16T17:00:00.000Z', end: '2026-11-16T17:30:00.000Z' },
      { start: '2026-11-16T17:30:00.000Z', end: '2026-11-16T18:00:00.000Z' },
    ],
  });
  render(<CalendarPanel onInsert={onInsert} />);
  fireEvent.click(screen.getByRole('button', { name: /find times/i }));
  await screen.findByTestId('calendar-slot-results');
  fireEvent.click(screen.getByRole('button', { name: /insert selected/i }));
  await waitFor(() => expect(onInsert).toHaveBeenCalledOnce());
  expect(onInsert.mock.calls[0][0]).toContain('America/Los_Angeles');
  expect(onInsert.mock.calls[0][0]).toContain('Mon, Nov 16');
});
