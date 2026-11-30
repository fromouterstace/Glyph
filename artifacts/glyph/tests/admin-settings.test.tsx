import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminSettings } from '@/components/admin-settings';

const h = vi.hoisted(() => ({
  signedIn: true,
  userId: 'user-a',
  admin: true,
  access: vi.fn(),
  mcpCheck: vi.fn(),
  mcpResult: undefined as
    | {
        status: string;
        checkedAt: string;
        detail: string;
        tools: Array<{ name: string; description: string }>;
      }
    | undefined,
}));
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: h.userId } }),
}));
vi.mock('@/lib/glyph', () => ({
  useSession: () => ({ isSignedIn: h.signedIn }),
}));
vi.mock('@workspace/api-client-react', () => ({
  getGetSystemAccessQueryKey: () => ['/system/access'],
  useGetSystemAccess: (options: unknown) => {
    h.access(options);
    return { data: { isSystemAdmin: h.admin } };
  },
  useCheckMcpRibHealth: () => ({
    mutate: h.mcpCheck,
    isPending: false,
    data: h.mcpResult,
  }),
}));
afterEach(() => {
  cleanup();
  h.signedIn = true;
  h.admin = true;
  h.userId = 'user-a';
  h.mcpResult = undefined;
  vi.clearAllMocks();
});

it('puts the authorized admin destination inside Settings', () => {
  render(<AdminSettings />);
  expect(screen.getByRole('heading', { name: 'Administration' })).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Open admin dashboard' })
      .getAttribute('href'),
  ).toBe('/settings/admin');
  expect(screen.getByTestId('settings-mcp-rib')).toBeTruthy();
  expect(h.access).toHaveBeenCalledWith({
    query: expect.objectContaining({
      queryKey: ['/system/access', 'user-a'],
      enabled: true,
    }),
  });
});

it('does not show privileged navigation for non-admins or signed-out accounts', () => {
  h.admin = false;
  const view = render(<AdminSettings />);
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByTestId('settings-mcp-rib')).toBeNull();
  h.admin = true;
  h.signedIn = false;
  view.rerender(<AdminSettings />);
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByTestId('settings-mcp-rib')).toBeNull();
});

it('shows sanitized status and discovered tools to administrators', () => {
  h.mcpResult = {
    status: 'connected',
    checkedAt: '2026-11-30T00:00:00.000Z',
    detail: 'Read-only bridge check succeeded.',
    tools: [{ name: 'bridge_status', description: 'Read-only health check.' }],
  };
  render(<AdminSettings />);
  expect(screen.getByTestId('mcp-rib-status').textContent).toContain(
    'Connected',
  );
  expect(screen.getByTestId('mcp-rib-tools').textContent).toContain(
    'Read-only health check.',
  );
  screen.getByTestId('button-mcp-rib-check').click();
  expect(h.mcpCheck).toHaveBeenCalledOnce();
});
