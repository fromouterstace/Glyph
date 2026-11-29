import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminSettings } from '@/components/admin-settings';

const h = vi.hoisted(() => ({
  signedIn: true,
  userId: 'user-a',
  admin: true,
  access: vi.fn(),
  mcpMutate: vi.fn(),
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
  useCheckMcpRibConnection: () => ({
    data: undefined,
    isPending: false,
    isError: false,
    error: undefined,
    mutate: h.mcpMutate,
  }),
}));
afterEach(() => {
  cleanup();
  h.signedIn = true;
  h.admin = true;
  h.userId = 'user-a';
  vi.clearAllMocks();
});

it('puts the authorized admin destination inside Settings', () => {
  render(<AdminSettings />);
  expect(screen.getByRole('heading', { name: 'Administration' })).toBeTruthy();
  expect(screen.getByTestId('mcp-rib-connection')).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Open admin dashboard' })
      .getAttribute('href'),
  ).toBe('/settings/admin');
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
  expect(screen.queryByTestId('mcp-rib-connection')).toBeNull();
  h.admin = true;
  h.signedIn = false;
  view.rerender(<AdminSettings />);
  expect(screen.queryByRole('link')).toBeNull();
});
