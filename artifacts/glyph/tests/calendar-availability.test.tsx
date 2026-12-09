import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  authorize: vi.fn(),
  bookingAuthorize: vi.fn(),
  createOffer: vi.fn(),
  updateAvailability: vi.fn(),
  calendarConnected: true,
  bookingConnected: true,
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
      calendarConnected: mocks.calendarConnected,
      bookingConnected: mocks.bookingConnected,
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
    mutateAsync: mocks.updateAvailability,
    isPending: false,
  }),
  findCalendarSlots: mocks.find,
  beginCalendarAuthorization: mocks.authorize,
  beginCalendarBookingAuthorization: mocks.bookingAuthorize,
  createCalendarBookingOffer: mocks.createOffer,
}));

import {
  CalendarAvailabilityPage,
  CalendarPanel,
} from '@/components/calendar-availability';
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/');
});

it('explains how to resolve a Google Calendar OAuth 403 denial', () => {
  window.history.replaceState({}, '', '/availability?calendar=denied');
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <CalendarAvailabilityPage />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('status').textContent).toMatch(/403 page/i);
  expect(screen.getByRole('status').textContent).toMatch(/test-user list/i);
});

it('saves organizer hours and invalidates only the calendar availability query', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  mocks.updateAvailability.mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={client}>
      <CalendarAvailabilityPage />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('Time zone'), {
    target: { value: 'America/New_York' },
  });
  fireEvent.change(screen.getByLabelText('Available from'), {
    target: { value: '08:30' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save custom hours' }));
  await waitFor(() =>
    expect(mocks.updateAvailability).toHaveBeenCalledWith({
      data: {
        timezone: 'America/New_York',
        days: [1, 2, 3, 4, 5],
        startTime: '08:30',
        endTime: '17:00',
        slotMinutes: 30,
      },
    }),
  );
  await screen.findByText('Custom hours saved.');
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: ['/api/glyph/calendar/availability'],
  });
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
  mocks.createOffer.mockResolvedValue({
    bookingUrl: `https://glyph.rocks/book/${'A'.repeat(43)}`,
  });
  render(<CalendarPanel onInsert={onInsert} />);
  fireEvent.click(screen.getByRole('button', { name: /find times/i }));
  await screen.findByTestId('calendar-slot-results');
  fireEvent.click(
    screen.getByRole('button', { name: /insert booking links/i }),
  );
  await waitFor(() => expect(onInsert).toHaveBeenCalledOnce());
  expect(onInsert.mock.calls[0][0].introduction).toContain(
    'America/Los_Angeles',
  );
  expect(onInsert.mock.calls[0][0].links[0].url).toContain('/book/');
  expect(onInsert.mock.calls[0][0].plainText).toContain('Book this time:');
  expect(mocks.createOffer).toHaveBeenCalledOnce();
});

it('requires separate event permission before offering recipient-bookable links', async () => {
  mocks.bookingConnected = false;
  const onInsert = vi.fn();
  mocks.find.mockResolvedValue({
    timezone: 'America/Los_Angeles',
    slots: [
      { start: '2026-11-16T17:00:00.000Z', end: '2026-11-16T17:30:00.000Z' },
    ],
  });
  render(<CalendarPanel onInsert={onInsert} />);
  fireEvent.click(screen.getByRole('button', { name: /find times/i }));
  await screen.findByTestId('calendar-slot-results');
  fireEvent.click(
    screen.getByRole('button', { name: /^enable booking links$/i }),
  );
  await waitFor(() => expect(mocks.bookingAuthorize).toHaveBeenCalledOnce());
  fireEvent.click(
    screen.getByRole('button', { name: /enable booking links first/i }),
  );
  await screen.findByText(
    /enable booking links before inserting clickable times/i,
  );
  expect(mocks.createOffer).not.toHaveBeenCalled();
  expect(onInsert).not.toHaveBeenCalled();
  mocks.bookingConnected = true;
});

it('keeps Calendar reconnect available after Google rejects a search and shows actionable errors', async () => {
  mocks.find.mockRejectedValue(
    new Error('The app administrator must enable Google Calendar API.'),
  );
  render(<CalendarPanel />);
  expect(screen.getByText(/Calendar booking is enabled/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /find times/i }));
  await screen.findByText(/administrator must enable Google Calendar API/);
  expect(
    (
      screen.getByRole('button', {
        name: 'Reconnect Calendar',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  expect(screen.queryByTestId('calendar-slot-results')).toBeNull();
  mocks.authorize.mockRejectedValue(new Error('OAuth setup is unavailable.'));
  fireEvent.click(screen.getByRole('button', { name: 'Reconnect Calendar' }));
  await screen.findByText('OAuth setup is unavailable.');
  expect(mocks.authorize).toHaveBeenCalledOnce();
});
