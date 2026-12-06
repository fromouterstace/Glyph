import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SalesforceSettings } from '@/components/salesforce-settings';
import type { SalesforceSettingsState } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  signedIn: true,
  admin: true,
  accessPending: false,
  accessError: false,
  retryAccess: vi.fn(),
  userId: 'owner-a',
  data: {
    enabled: false,
    configured: false,
    workerEnabled: true,
    counts: {},
    calendarClickEnabled: false,
    calendarClickUrl: '',
    calendarClickCounts: {},
    recent: [],
  } as SalesforceSettingsState,
  mutate: vi.fn(),
  verify: vi.fn(),
  query: vi.fn(),
  invalidate: vi.fn(),
  reset: vi.fn(),
  resetVerify: vi.fn(),
  verified: false,
  options: undefined as
    { mutation?: { onSettled?: () => Promise<void> } } | undefined,
}));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: h.userId } }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
}));
vi.mock('@/lib/glyph', () => ({
  useSession: () => ({ isSignedIn: h.signedIn }),
  errorText: (e: Error) => e.message,
}));
vi.mock('@workspace/api-client-react', () => ({
  getGetSystemAccessQueryKey: () => ['/access'],
  getGetSalesforceSettingsQueryKey: () => ['/salesforce/settings'],
  useGetSystemAccess: () => ({
    data: { isSystemAdmin: h.admin },
    isPending: h.accessPending,
    isError: h.accessError,
    refetch: h.retryAccess,
  }),
  useGetSalesforceSettings: (options: unknown) => {
    h.query(options);
    return { data: h.data, error: null, isError: false };
  },
  useUpdateSalesforceSettings: (options: typeof h.options) => {
    h.options = options;
    return { mutate: h.mutate, reset: h.reset, isPending: false, error: null };
  },
  useVerifySalesforceConnection: () => ({
    mutate: h.verify,
    reset: h.resetVerify,
    isPending: false,
    error: null,
    isSuccess: h.verified,
  }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.signedIn = true;
  h.admin = true;
  h.accessPending = false;
  h.accessError = false;
  h.userId = 'owner-a';
  h.verified = false;
  h.data = {
    enabled: false,
    configured: false,
    workerEnabled: true,
    counts: {},
    calendarClickEnabled: false,
    calendarClickUrl: '',
    calendarClickCounts: {},
    recent: [],
  };
});
it('distinguishes a pending administrator check from denied access', () => {
  h.accessPending = true;
  render(<SalesforceSettings />);
  expect(screen.getByRole('status').textContent).toContain(
    'Checking administrator access',
  );
  fireEvent.click(screen.getByTestId('button-salesforce-enable'));
  fireEvent.click(screen.getByTestId('button-salesforce-verify'));
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.verify).not.toHaveBeenCalled();
});
it.each([true, false])(
  'explains a failed administrator lookup without trusting cached access %s',
  (cachedAdmin) => {
    h.admin = cachedAdmin;
    h.accessError = true;
    render(<SalesforceSettings />);
    expect(screen.getByRole('alert').textContent).toContain(
      'does not mean your account lacks permission',
    );
    fireEvent.click(screen.getByTestId('button-salesforce-enable'));
    fireEvent.click(screen.getByTestId('button-salesforce-verify'));
    expect(h.mutate).not.toHaveBeenCalled();
    expect(h.verify).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry administrator check' }),
    );
    expect(h.retryAccess).toHaveBeenCalledOnce();
  },
);
it('preserves emergency opt-out when the administrator lookup fails in Preview', () => {
  h.accessError = true;
  h.data.enabled = true;
  h.data.workerEnabled = false;
  render(<SalesforceSettings />);
  fireEvent.click(screen.getByTestId('button-salesforce-enable'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: false } });
});
it('links the disabled Preview control to its explanation', () => {
  h.data.workerEnabled = false;
  render(<SalesforceSettings />);
  const control = screen.getByTestId('button-salesforce-enable');
  expect(
    document.getElementById(control.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toContain('unavailable in development Preview');
  expect(h.mutate).not.toHaveBeenCalled();
});
it('discloses all-opportunity matching, privacy and approximate signals before opt-in', () => {
  render(<SalesforceSettings />);
  expect(screen.getByText(/every linked Opportunity/)).toBeTruthy();
  expect(screen.getByText(/No historical backfill/)).toBeTruthy();
  expect(screen.getByText(/not verified human engagement/)).toBeTruthy();
  expect(h.mutate).not.toHaveBeenCalled();
});
it('submits only the ownerless enable contract and refreshes the owner-specific query', async () => {
  render(<SalesforceSettings />);
  fireEvent.click(screen.getByTestId('button-salesforce-enable'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: true } });
  await h.options?.mutation?.onSettled?.();
  expect(h.invalidate).toHaveBeenCalledWith({
    queryKey: ['/salesforce/settings', 'owner-a'],
  });
});
it('requires an exact configured HTTPS link and discloses the single-recipient matching rule', () => {
  render(<SalesforceSettings />);
  const input = screen.getByTestId('salesforce-calendar-click-url');
  fireEvent.change(input, {
    target: { value: 'https://calendar.notion.so/meet/stacybradford/chat' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Enable workflow' }));
  expect(h.mutate).toHaveBeenCalledWith({
    data: {
      calendarClickEnabled: true,
      calendarClickUrl: 'https://calendar.notion.so/meet/stacybradford/chat',
    },
  });
  expect(
    screen.getByTestId('settings-salesforce').textContent,
  ).toContain('exactly one recipient');
  expect(
    screen.getByTestId('settings-salesforce').textContent,
  ).toContain('approximate');
});
it('allows disabling a previously enabled calendar workflow after admin access is removed', () => {
  h.admin = false;
  h.data.calendarClickEnabled = true;
  h.data.calendarClickUrl =
    'https://calendar.notion.so/meet/stacybradford/chat';
  render(<SalesforceSettings />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Disable workflow' }),
  );
  expect(h.mutate).toHaveBeenCalledWith({
    data: { calendarClickEnabled: false },
  });
});
it('Preview prevents activation while allowing read-only connection verification', () => {
  h.data.workerEnabled = false;
  render(<SalesforceSettings />);
  fireEvent.click(screen.getByTestId('button-salesforce-enable'));
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-salesforce-verify'));
  expect(h.verify).toHaveBeenCalledOnce();
});
it('role removal blocks verification and activation but never emergency opt-out', () => {
  h.admin = false;
  const view = render(<SalesforceSettings />);
  fireEvent.click(screen.getByTestId('button-salesforce-enable'));
  fireEvent.click(screen.getByTestId('button-salesforce-verify'));
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.verify).not.toHaveBeenCalled();
  h.data.enabled = true;
  view.rerender(<SalesforceSettings />);
  fireEvent.click(screen.getByText('Disable my Salesforce logging'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: false } });
});
it('shows held/unmatched outcomes and target receipts without private email content', () => {
  h.data.counts = { uncertain: 2, blocked: 1, unmatched: 4 };
  h.data.recent = [
    {
      eventId: 'event-a',
      status: 'blocked',
      errorCode: 'ambiguous_recipient',
      confirmedTasks: 1,
      updatedAt: '2026-11-27T10:00:00Z',
    },
  ];
  h.verified = true;
  render(<SalesforceSettings />);
  expect(
    screen.getByTestId('salesforce-delivery-status').textContent,
  ).toContain('3 held');
  expect(screen.getByTestId('salesforce-recent').textContent).toContain(
    'ambiguous recipient',
  );
  expect(screen.getByRole('status').textContent).toContain(
    'No records were created',
  );
});
it('scopes cached results and reset state to the signed-in owner', () => {
  const view = render(<SalesforceSettings />);
  h.userId = 'owner-b';
  view.rerender(<SalesforceSettings />);
  expect(h.query).toHaveBeenLastCalledWith(
    expect.objectContaining({
      query: expect.objectContaining({
        queryKey: ['/salesforce/settings', 'owner-b'],
      }),
    }),
  );
  expect(h.reset).toHaveBeenCalledTimes(2);
  h.signedIn = false;
  view.rerender(<SalesforceSettings />);
  expect(screen.queryByTestId('settings-salesforce')).toBeNull();
});
