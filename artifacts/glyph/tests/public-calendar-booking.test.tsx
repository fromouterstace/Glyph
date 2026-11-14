import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  getGetPublicCalendarBookingUrl,
  getBookPublicCalendarTimeUrl,
} from '@workspace/api-client-react';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  book: vi.fn(),
}));
vi.mock('@workspace/api-client-react', async (original) => ({
  ...(await original<object>()),
  getPublicCalendarBooking: api.get,
  bookPublicCalendarTime: api.book,
}));

import PublicCalendarBookingPage from '@/pages/public-calendar-booking';

const token = 'A'.repeat(43);
const slot = {
  start: '2026-11-16T17:00:00.000Z',
  end: '2026-11-16T17:30:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  api.get.mockReset();
  api.book.mockReset();
  window.history.replaceState({}, '', '/');
});

it('pins generated booking reads and confirmations to the real public API route', () => {
  const expected = `/api/glyph/public/calendar/bookings/${token}`;
  expect(getGetPublicCalendarBookingUrl(token)).toBe(expected);
  expect(getBookPublicCalendarTimeUrl(token)).toBe(expected);
});

it('never displays a raw upstream HTML error', async () => {
  window.history.replaceState({}, '', `/book/${token}`);
  api.get.mockRejectedValue(
    new Error('HTTP 404 <!DOCTYPE html><pre>Cannot GET</pre>'),
  );
  render(<PublicCalendarBookingPage />);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('ask the sender for a fresh link');
  expect(alert.textContent).not.toContain('DOCTYPE');
});

it('clears a guest form when the recipient switches to another booking link', async () => {
  window.history.replaceState({}, '', `/book/${token}`);
  api.get.mockResolvedValue({
    state: 'open',
    timezone: 'UTC',
    durationMinutes: 30,
    expiresAt: '2026-12-14T00:00:00.000Z',
    slots: [slot],
  });
  render(<PublicCalendarBookingPage />);
  await screen.findByLabelText('Your name');
  fireEvent.change(screen.getByLabelText('Your name'), {
    target: { value: 'Ada Guest' },
  });
  fireEvent.change(screen.getByLabelText('Your email'), {
    target: { value: 'ada@example.test' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  window.history.pushState({}, '', `/book/${'B'.repeat(43)}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe(
    '',
  );
  expect((screen.getByLabelText('Your email') as HTMLInputElement).value).toBe(
    '',
  );
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(
    false,
  );
  expect(api.book).not.toHaveBeenCalled();
});

it('does not create a booking on page load and requires guest confirmation before submission', async () => {
  window.history.replaceState(
    {},
    '',
    `/book/${token}?slot=${encodeURIComponent(slot.start)}`,
  );
  api.get.mockResolvedValue({
    state: 'open',
    timezone: 'America/Los_Angeles',
    durationMinutes: 30,
    expiresAt: '2026-12-14T00:00:00.000Z',
    slots: [slot],
  });
  api.book.mockResolvedValue({
    state: 'booked',
    ...slot,
    timezone: 'America/Los_Angeles',
    confirmationStatus: 'pending',
  });
  render(<PublicCalendarBookingPage />);
  await screen.findByText(/Select one available time/i);
  expect(api.book).not.toHaveBeenCalled();
  expect((screen.getByRole('radio') as HTMLInputElement).checked).toBe(true);
  const submit = screen.getByRole('button', {
    name: /confirm time and send invitation/i,
  }) as HTMLButtonElement;
  fireEvent.change(screen.getByLabelText('Your name'), {
    target: { value: 'Ada Guest' },
  });
  fireEvent.change(screen.getByLabelText('Your email'), {
    target: { value: 'ada@example.test' },
  });
  expect(submit.disabled).toBe(true);
  fireEvent.submit(submit.closest('form')!);
  expect(api.book).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  await waitFor(() => expect(api.book).toHaveBeenCalledOnce());
  expect(api.book).toHaveBeenCalledWith(token, {
    start: slot.start,
    guestName: 'Ada Guest',
    guestEmail: 'ada@example.test',
    confirm: true,
  });
  await screen.findByText(/Your meeting is booked/);
  expect(screen.getByText(/Confirmation email is queued/)).toBeTruthy();
  expect(screen.getByText(/Monday, November 16, 9:00 AM PST/)).toBeTruthy();
});

it('protects booking URLs with page metadata and restores it on unmount', async () => {
  window.history.replaceState({}, '', `/book/${token}`);
  api.get.mockRejectedValue(new Error('Unavailable'));
  const previousTitle = document.title;
  const page = render(<PublicCalendarBookingPage />);
  await screen.findByRole('alert');
  expect(
    document.querySelector<HTMLMetaElement>('meta[name="referrer"]')?.content,
  ).toBe('no-referrer');
  expect(
    document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content,
  ).toBe('noindex, nofollow');
  page.unmount();
  expect(document.title).toBe(previousTitle);
  expect(document.querySelector('meta[name="referrer"]')).toBeNull();
  expect(document.querySelector('meta[name="robots"]')).toBeNull();
});

it('shows already-booked links without offering another time', async () => {
  window.history.replaceState({}, '', `/book/${token}`);
  api.get.mockResolvedValue({
    state: 'booked',
    timezone: 'UTC',
    durationMinutes: 30,
    expiresAt: '2026-12-14T00:00:00.000Z',
    slots: [],
  });
  render(<PublicCalendarBookingPage />);
  await screen.findByText(/This booking link has been used/);
  expect(screen.queryByRole('button', { name: /confirm time/i })).toBeNull();
  expect(api.book).not.toHaveBeenCalled();
});

it('refreshes confirmation status without booking or sending a second time', async () => {
  vi.useFakeTimers();
  window.history.replaceState({}, '', `/book/${token}`);
  const offer = {
    state: 'open',
    timezone: 'UTC',
    slots: [slot],
    durationMinutes: 30,
    expiresAt: '2026-12-14T00:00:00.000Z',
  };
  api.get.mockResolvedValue(offer);
  api.book.mockResolvedValue({
    state: 'booked',
    ...slot,
    timezone: 'UTC',
    confirmationStatus: 'pending',
  });
  await act(async () => {
    render(<PublicCalendarBookingPage />);
  });
  fireEvent.change(screen.getByLabelText('Your name'), {
    target: { value: 'Ada Guest' },
  });
  fireEvent.change(screen.getByLabelText('Your email'), {
    target: { value: 'ada@example.test' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: /confirm time and send invitation/i }),
    );
  });
  expect(screen.getByText(/Confirmation email is queued/)).toBeTruthy();
  api.get.mockResolvedValue({
    ...offer,
    state: 'booked',
    slots: [],
    confirmationStatus: 'sent',
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_500);
  });
  expect(
    screen.getByText(/Confirmation email sent to you and the organizer/),
  ).toBeTruthy();
  expect(api.book).toHaveBeenCalledOnce();
});

it('renders existing UTC instants as Pacific daylight time without changing the selected instant', async () => {
  window.history.replaceState({}, '', `/book/${token}`);
  api.get.mockResolvedValue({
    state: 'open',
    timezone: 'UTC',
    durationMinutes: 30,
    expiresAt: '2027-07-01T00:00:00.000Z',
    slots: [
      { start: '2027-06-01T16:00:00.000Z', end: '2027-06-01T16:30:00.000Z' },
    ],
  });
  render(<PublicCalendarBookingPage />);
  expect(await screen.findByText(/9:00 AM PDT/)).toBeTruthy();
  expect((screen.getByRole('radio') as HTMLInputElement).value).toBe(
    '2027-06-01T16:00:00.000Z',
  );
  expect(screen.getByText(/Times are shown in Pacific time/)).toBeTruthy();
  expect(api.book).not.toHaveBeenCalled();
});

it('shows expired or invalid link errors without trying to book', async () => {
  window.history.replaceState({}, '', `/book/${token}`);
  api.get.mockRejectedValue({
    status: 410,
    data: { error: 'This booking link has expired.' },
  });
  render(<PublicCalendarBookingPage />);
  await screen.findByRole('alert');
  expect(screen.getByRole('alert').textContent).toContain('expired');
  expect(api.book).not.toHaveBeenCalled();
});
