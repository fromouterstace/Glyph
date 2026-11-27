import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SalesforceSettings } from '@/components/salesforce-settings';
import type { SalesforceSettingsState } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  signedIn: true,
  admin: true,
  userId: 'owner-a',
  data: {
    enabled: false,
    configured: false,
    workerEnabled: true,
    counts: {},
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
  useGetSystemAccess: () => ({ data: { isSystemAdmin: h.admin } }),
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
  h.userId = 'owner-a';
  h.verified = false;
  h.data = {
    enabled: false,
    configured: false,
    workerEnabled: true,
    counts: {},
    recent: [],
  };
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
