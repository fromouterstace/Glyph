import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const st = vi.hoisted(() => ({
  userId: 'user_1',
  canRequest: true,
  calls: [] as unknown[][],
  result: {} as Record<string, unknown>,
}));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: st.userId } }),
}));
vi.mock('@/lib/glyph', () => ({
  useSession: () => ({ canRequest: st.canRequest, isSignedIn: st.canRequest }),
  errorText: (e: unknown) => String((e as Error)?.message ?? e),
}));
vi.mock('@workspace/api-client-react', () => ({
  getGetAccountSecurityQueryKey: (p?: unknown) => [
    '/api/glyph/security',
    ...(p ? [p] : []),
  ],
  useGetAccountSecurity: (...a: unknown[]) => {
    st.calls.push(a);
    return st.result;
  },
}));
import { AccountSecuritySettings } from '@/components/account-security-settings';

const base = {
  checkedAt: '2025-01-02T00:00:00Z',
  lastSignInAt: null,
  activeSessionCount: 2,
  observedLoginCount: 3,
  deniedAdminCount: 1,
  activeMcpGrantCount: 0,
  checks: [
    { id: 'mfa', title: 'MFA', status: 'review', detail: 'Not enabled' },
  ],
  sessions: [
    {
      id: 'fp1',
      current: true,
      status: 'active',
      startedAt: '2025-01-01T00:00:00Z',
      lastActiveAt: '2025-01-02T00:00:00Z',
      expiresAt: '2025-01-09T00:00:00Z',
      ipAddress: null,
      browser: null,
      device: null,
      country: null,
      impersonated: false,
    },
  ],
  totalSessions: 30,
  offset: 0,
  limit: 25,
  hasMore: true,
};
const refetch = vi.fn();
beforeEach(() => {
  st.userId = 'user_1';
  st.canRequest = true;
  st.calls = [];
  st.result = { data: base, isError: false, isFetching: false, refetch };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('scopes the query to the user, polls and renders no request when signed out', () => {
  render(<AccountSecuritySettings />);
  const opts = st.calls[0][1] as {
    query: { enabled: boolean; queryKey: unknown[]; refetchInterval: number };
  };
  expect(opts.query.enabled).toBe(true);
  expect(opts.query.queryKey).toContain('user_1');
  expect(opts.query.refetchInterval).toBeGreaterThan(0);
  cleanup();
  st.canRequest = false;
  st.calls = [];
  render(<AccountSecuritySettings />);
  expect(
    (st.calls[0][1] as { query: { enabled: boolean } }).query.enabled,
  ).toBe(false);
  expect(screen.queryByTestId('settings-account-security')).toBeNull();
});

it('shows IP caveat and missing values without synthesizing them', () => {
  render(<AccountSecuritySettings />);
  expect(screen.getByTestId('caveat-ip').textContent).toMatch(
    /not guaranteed to be the original login IP/,
  );
  expect(screen.getByTestId('caveat-ip').textContent).toMatch(/VPN/);
  expect(screen.getByTestId('text-session-ip-fp1').textContent).toBe(
    'IP not reported',
  );
  expect(screen.getByTestId('text-last-sign-in').textContent).toMatch(
    /not reported/,
  );
  expect(screen.getByTestId('status-check-mfa').textContent).toBe('Review');
});

it('paginates with offset/limit', () => {
  render(<AccountSecuritySettings />);
  expect(screen.getByTestId('text-session-range').textContent).toBe(
    '1-1 of 30',
  );
  expect(
    (screen.getByTestId('button-sessions-prev') as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('button-sessions-next'));
  expect(st.calls.at(-1)![0]).toEqual({ offset: 25, limit: 25 });
});

it('resets pagination when the signed-in account changes', () => {
  const view = render(<AccountSecuritySettings />);
  fireEvent.click(screen.getByTestId('button-sessions-next'));
  expect(st.calls.at(-1)![0]).toEqual({ offset: 25, limit: 25 });
  st.userId = 'user_2';
  view.rerender(<AccountSecuritySettings />);
  expect(st.calls.at(-1)![0]).toEqual({ offset: 0, limit: 25 });
  const options = st.calls.at(-1)![1] as { query: { queryKey: unknown[] } };
  expect(options.query.queryKey).toContain('user_2');
});

it('shows honest empty state', () => {
  st.result = {
    ...st.result,
    data: { ...base, sessions: [], totalSessions: 0, hasMore: false },
  };
  render(<AccountSecuritySettings />);
  expect(screen.getByTestId('empty-sessions').textContent).toMatch(/not proof/);
});

it('shows error with retry', () => {
  st.result = {
    data: undefined,
    isError: true,
    error: new Error('boom'),
    isFetching: false,
    refetch,
  };
  render(<AccountSecuritySettings />);
  expect(screen.getByText(/boom/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(refetch).toHaveBeenCalled();
});
