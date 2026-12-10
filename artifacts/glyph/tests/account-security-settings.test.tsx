import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

const st = vi.hoisted(() => ({
  userId: 'user_1',
  canRequest: true,
  calls: [] as unknown[][],
  result: {} as Record<string, unknown>,
  revoke: vi.fn(),
  revokeMcp: vi.fn(),
  signOut: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: st.userId } }),
  useAuth: () => ({ sessionId: 'current-clerk-session' }),
  useClerk: () => ({ signOut: st.signOut }),
}));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: st.invalidate }),
}));
vi.mock('@/lib/glyph', () => ({
  basePath: '/glyph',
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
  useRevokeAccountSession: () => ({ mutateAsync: st.revoke }),
  useRevokeAccountMcpClient: () => ({ mutateAsync: st.revokeMcp }),
}));
import { AccountSecuritySettings } from '@/components/account-security-settings';

const base = {
  checkedAt: '2025-01-02T00:00:00Z',
  lastSignInAt: null,
  activeSessionCount: 2,
  observedLoginCount: 3,
  deniedAdminCount: 1,
  activeMcpGrantCount: 0,
  mcpClients: [],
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
  st.revoke.mockReset().mockResolvedValue({ ok: true });
  st.revokeMcp.mockReset().mockResolvedValue({ ok: true, revokedCount: 3 });
  st.signOut.mockReset().mockResolvedValue(undefined);
  st.invalidate.mockReset().mockResolvedValue(undefined);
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

it('confirms before signing out only the current browser session using Clerk', async () => {
  render(<AccountSecuritySettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Log out this session' }));
  expect(screen.getByRole('alertdialog').textContent).toMatch(
    /Save any unsaved work/,
  );
  expect(st.signOut).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(st.signOut).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Log out this session' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm log out' }));
  await waitFor(() =>
    expect(st.signOut).toHaveBeenCalledWith({
      sessionId: 'current-clerk-session',
      redirectUrl: '/glyph/sign-in',
    }),
  );
  expect(st.revoke).not.toHaveBeenCalled();
});

it('revokes the selected other session, invalidates history, and preserves this browser', async () => {
  st.result = {
    ...st.result,
    data: {
      ...base,
      offset: 25,
      sessions: [{ ...base.sessions[0], current: false }],
    },
  };
  render(<AccountSecuritySettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Log out session' }));
  expect(screen.getByRole('alertdialog').textContent).toMatch(
    /This browser will stay signed in/,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Confirm log out' }));
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain(
      'Session logged out',
    ),
  );
  expect(st.revoke).toHaveBeenCalledExactlyOnceWith({
    data: { sessionFingerprint: 'fp1', offset: 25 },
  });
  expect(st.invalidate).toHaveBeenCalledWith({
    queryKey: ['/api/glyph/security'],
  });
  expect(st.signOut).not.toHaveBeenCalled();
});

it('shows provider failure without claiming logout or retrying automatically', async () => {
  st.result = {
    ...st.result,
    data: { ...base, sessions: [{ ...base.sessions[0], current: false }] },
  };
  st.revoke.mockRejectedValue(new Error('Logout could not be confirmed'));
  render(<AccountSecuritySettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Log out session' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm log out' }));
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain(
      'could not be confirmed',
    ),
  );
  expect(st.revoke).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Session logged out.')).toBeNull();
});

it('does not offer logout on ended sessions and clears confirmations when switching accounts', () => {
  const view = render(<AccountSecuritySettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Log out this session' }));
  st.userId = 'user_2';
  view.rerender(<AccountSecuritySettings />);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  st.result = {
    ...st.result,
    data: { ...base, sessions: [{ ...base.sessions[0], status: 'revoked' }] },
  };
  view.rerender(<AccountSecuritySettings />);
  expect(screen.queryByRole('button', { name: /log out/i })).toBeNull();
});

const frevanaClient = {
  clientId: 'client_frevana',
  clientName: 'Frevana MCP Client',
  activeGrantCount: 3,
  scopes: ['glyph:read', 'glyph:company:research'],
  latestGrantedAt: '2026-12-06T00:00:00Z',
};

it('confirms before revoking an MCP client and invalidates security queries', async () => {
  st.result = {
    ...st.result,
    data: { ...base, activeMcpGrantCount: 3, mcpClients: [frevanaClient] },
  };
  render(<AccountSecuritySettings />);
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Revoke MCP access for Frevana MCP Client',
    }),
  );
  expect(screen.getByRole('alertdialog').textContent).toMatch(
    /does not delete any Glyph records/,
  );
  expect(st.revokeMcp).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm revoke' }));
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain(
      'Revoked 3 active grants',
    ),
  );
  expect(st.revokeMcp).toHaveBeenCalledExactlyOnceWith({
    data: { clientId: 'client_frevana' },
  });
  expect(st.invalidate).toHaveBeenCalledWith({
    queryKey: ['/api/glyph/security'],
  });
});

it('shows MCP revocation failure without claiming revocation or retrying', async () => {
  st.result = {
    ...st.result,
    data: { ...base, activeMcpGrantCount: 3, mcpClients: [frevanaClient] },
  };
  st.revokeMcp.mockRejectedValue(new Error('No active grants remain'));
  render(<AccountSecuritySettings />);
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Revoke MCP access for Frevana MCP Client',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Confirm revoke' }));
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain(
      'No active grants remain',
    ),
  );
  expect(st.revokeMcp).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('status')).toBeNull();
});
