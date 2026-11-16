import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ReadAccessSettings } from '@/components/read-access-settings';

const h = vi.hoisted(() => ({
  userId: 'owner-a',
  signedIn: true,
  issue: vi.fn(),
  revoke: vi.fn(),
  reset: vi.fn(),
  refetch: vi.fn(),
  query: vi.fn(),
  mutation: vi.fn(),
  data: [] as Array<{
    id: string;
    label: string;
    expiresAt: string;
    revokedAt: string | null;
  }>,
  failed: false,
}));
vi.mock('@clerk/react', () => ({
  useAuth: () => ({ userId: h.userId, isSignedIn: h.signedIn }),
}));
vi.mock('@workspace/api-client-react', () => ({
  useListReadAccess: (options: unknown) => {
    h.query(options);
    return {
      data: h.data,
      isPending: false,
      isError: h.failed,
      error: new Error('Unavailable'),
      refetch: h.refetch,
    };
  },
  useCreateReadAccess: (options: unknown) => {
    h.mutation(options);
    return { mutateAsync: h.issue, reset: h.reset, isPending: false };
  },
  useRevokeReadAccess: () => ({
    mutateAsync: h.revoke,
    reset: h.reset,
    isPending: false,
  }),
}));
vi.mock('@/lib/glyph', () => ({ errorText: (error: Error) => error.message }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.data = [];
  h.failed = false;
  h.userId = 'owner-a';
  h.signedIn = true;
});
it('shows a credential once, masks it, resets mutation state and refetches metadata', async () => {
  h.issue.mockResolvedValue({ token: 'fixture-credential' });
  render(<ReadAccessSettings />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Create read-only credential' }),
  );
  const field = await screen.findByLabelText('New read-only credential');
  expect(field.getAttribute('type')).toBe('password');
  expect((field as HTMLInputElement).value).not.toBe('fixture-credential');
  expect(document.body.innerHTML).not.toContain('fixture-credential');
  fireEvent.click(
    screen.getByRole('button', { name: 'Reveal for manual copy' }),
  );
  expect((field as HTMLInputElement).value).toBe('fixture-credential');
  expect(h.issue).toHaveBeenCalledWith({ data: { label: 'McpRib / Frevana' } });
  expect(h.mutation).toHaveBeenCalledWith({ mutation: { gcTime: 0 } });
  expect(h.reset).toHaveBeenCalled();
  await waitFor(() => expect(h.refetch).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss credential' }));
  expect(screen.queryByLabelText('New read-only credential')).toBeNull();
});
it('clears secret-bearing state on account change and scopes metadata query keys', async () => {
  h.issue.mockResolvedValue({ token: 'fixture-credential' });
  const view = render(<ReadAccessSettings />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Create read-only credential' }),
  );
  await screen.findByLabelText('New read-only credential');
  h.userId = 'owner-b';
  view.rerender(<ReadAccessSettings />);
  expect(screen.queryByLabelText('New read-only credential')).toBeNull();
  expect(h.query).toHaveBeenLastCalledWith({
    query: expect.objectContaining({ queryKey: ['read-access', 'owner-b'] }),
  });
  h.signedIn = false;
  view.rerender(<ReadAccessSettings />);
  expect(screen.queryByRole('heading')).toBeNull();
});
it('shows mutation failures and blocks creation when the metadata request fails', async () => {
  h.issue.mockRejectedValue(new Error('Revoke an active credential first.'));
  const view = render(<ReadAccessSettings />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Create read-only credential' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Revoke an active credential first.',
  );
  expect(screen.queryByLabelText('New read-only credential')).toBeNull();
  h.failed = true;
  view.rerender(<ReadAccessSettings />);
  expect(
    (
      screen.getByRole('button', {
        name: 'Create read-only credential',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});
it('revoke uses the selected grant ID and refreshes the list', async () => {
  h.data = [
    {
      id: 'grant-a',
      label: 'Fixture',
      expiresAt: '2099-01-01T00:00:00Z',
      revokedAt: null,
    },
  ];
  h.revoke.mockResolvedValue({});
  render(<ReadAccessSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
  await waitFor(() => expect(h.refetch).toHaveBeenCalled());
  expect(h.revoke).toHaveBeenCalledWith({ id: 'grant-a' });
});
