import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SlackSettings } from '@/components/slack-settings';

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
    channel: 'ops-sales',
    workerEnabled: true,
    counts: {} as Record<string, number>,
  },
  query: vi.fn(),
  mutate: vi.fn(),
  test: vi.fn(),
  invalidate: vi.fn(),
  reset: vi.fn(),
  resetTest: vi.fn(),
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
  getGetSlackSettingsQueryKey: () => ['/slack/settings'],
  useGetSystemAccess: () => ({
    data: { isSystemAdmin: h.admin },
    isPending: h.accessPending,
    isError: h.accessError,
    refetch: h.retryAccess,
  }),
  useGetSlackSettings: (options: unknown) => {
    h.query(options);
    return { data: h.data, error: null, isError: false };
  },
  useUpdateSlackSettings: (options: typeof h.options) => {
    h.options = options;
    return { mutate: h.mutate, reset: h.reset, isPending: false, error: null };
  },
  useTestSlackConnection: () => ({
    mutate: h.test,
    reset: h.resetTest,
    isPending: false,
    error: null,
    isSuccess: false,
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
  h.data = {
    enabled: false,
    configured: false,
    channel: 'ops-sales',
    workerEnabled: true,
    counts: {},
  };
});
it('shows pending administrator access instead of hiding the integration', () => {
  h.admin = false;
  h.accessPending = true;
  render(<SlackSettings />);
  expect(screen.getByRole('status').textContent).toContain(
    'Checking administrator access',
  );
  fireEvent.click(screen.getByTestId('button-slack-enable'));
  fireEvent.click(screen.getByTestId('button-slack-test'));
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.test).not.toHaveBeenCalled();
});
it.each([true, false])(
  'explains a failed administrator lookup without trusting cached access %s',
  (cachedAdmin) => {
    h.admin = cachedAdmin;
    h.accessError = true;
    render(<SlackSettings />);
    expect(screen.getByRole('alert').textContent).toContain(
      'does not mean your account lacks permission',
    );
    fireEvent.click(screen.getByTestId('button-slack-enable'));
    fireEvent.click(screen.getByTestId('button-slack-test'));
    expect(h.mutate).not.toHaveBeenCalled();
    expect(h.test).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry administrator check' }),
    );
    expect(h.retryAccess).toHaveBeenCalledOnce();
  },
);
it('preserves emergency opt-out when the administrator lookup fails in Preview', () => {
  h.accessError = true;
  h.data.configured = true;
  h.data.enabled = true;
  h.data.workerEnabled = false;
  render(<SlackSettings />);
  fireEvent.click(screen.getByTestId('button-slack-enable'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: false } });
});
it('links the disabled Preview control to its explanation', () => {
  h.data.workerEnabled = false;
  render(<SlackSettings />);
  const control = screen.getByTestId('button-slack-enable');
  expect(
    document.getElementById(control.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toContain('unavailable in development Preview');
  expect(h.mutate).not.toHaveBeenCalled();
});
it('explains the exact metadata sharing and approximate-signal boundaries before enabling', () => {
  render(<SlackSettings />);
  expect(screen.getByText(/Everyone in the connected channel/)).toBeTruthy();
  expect(screen.getByText(/not verified human reads/)).toBeTruthy();
  expect(screen.getByText(/No historical backfill/)).toBeTruthy();
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.test).not.toHaveBeenCalled();
});
it('hides shared-connector controls from signed-out and non-admin accounts', () => {
  h.admin = false;
  h.data.configured = false;
  const view = render(<SlackSettings />);
  expect(screen.queryByTestId('settings-slack')).toBeNull();
  h.admin = true;
  h.signedIn = false;
  view.rerender(<SlackSettings />);
  expect(screen.queryByTestId('settings-slack')).toBeNull();
});
it('sends the actual enable contract without a client-supplied owner', async () => {
  render(<SlackSettings />);
  fireEvent.click(screen.getByTestId('button-slack-enable'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: true } });
  await h.options?.mutation?.onSettled?.();
  expect(h.invalidate).toHaveBeenCalledWith({
    queryKey: ['/slack/settings', 'owner-a'],
  });
});
it('keeps Preview forwarding disabled but permits an explicit synthetic test', () => {
  h.data.workerEnabled = false;
  render(<SlackSettings />);
  fireEvent.click(screen.getByTestId('button-slack-enable'));
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-slack-test'));
  expect(h.test).toHaveBeenCalledOnce();
  expect(screen.getByText(/unavailable in development Preview/)).toBeTruthy();
});
it('shows confirmed, pending and held counts and provides immediate opt-out', () => {
  h.data.enabled = true;
  h.data.counts = { pending: 2, sent: 3, uncertain: 4, blocked: 1 };
  render(<SlackSettings />);
  expect(screen.getByTestId('slack-delivery-status').textContent).toContain(
    '5 held for review',
  );
  fireEvent.click(screen.getByText('Disable my Slack alerts'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: false } });
});
it('scopes polling and mutation state to the current signed-in account', () => {
  const view = render(<SlackSettings />);
  h.userId = 'owner-b';
  view.rerender(<SlackSettings />);
  expect(h.query).toHaveBeenLastCalledWith(
    expect.objectContaining({
      query: expect.objectContaining({
        queryKey: ['/slack/settings', 'owner-b'],
        refetchInterval: 30_000,
      }),
    }),
  );
  expect(h.reset).toHaveBeenCalledTimes(2);
  expect(h.resetTest).toHaveBeenCalledTimes(2);
});
it('preserves emergency opt-out after administrator access is removed', () => {
  h.admin = false;
  h.data.configured = true;
  h.data.enabled = true;
  render(<SlackSettings />);
  fireEvent.click(screen.getByText('Disable my Slack alerts'));
  expect(h.mutate).toHaveBeenCalledWith({ data: { enabled: false } });
  fireEvent.click(screen.getByTestId('button-slack-test'));
  expect(h.test).not.toHaveBeenCalled();
});
