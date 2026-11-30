import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
} from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { IndividualArchive } from '@/components/individual-archive';

const calls = vi.hoisted(() => ({ archive: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getListIndividualSequencesQueryKey: () => ['/api/glyph/individual-sequences'],
  useArchiveUnapprovedIndividualSequences: (options: {
    mutation: { onSuccess: (data: { archivedCount: number }) => Promise<void> };
  }) =>
    useMutation({
      mutationFn: calls.archive,
      ...options.mutation,
    }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function mount() {
  const cache = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  const onArchived = vi.fn();
  render(
    <QueryClientProvider client={cache}>
      <IndividualArchive onArchived={onArchived} />
    </QueryClientProvider>,
  );
  return { cache, onArchived };
}
it('requires confirmation, retains approved/sent scope, and refreshes queue and detail caches', async () => {
  calls.archive.mockResolvedValue({ archivedCount: 145 });
  const { cache, onArchived } = mount();
  cache.setQueryData(['/api/glyph/individual-sequences'], { drafts: [] });
  cache.setQueryData(['/api/glyph/individual-sequences/draft-id'], {
    draft: {},
  });
  fireEvent.click(screen.getByTestId('button-archive-individual'));
  expect(calls.archive).not.toHaveBeenCalled();
  expect(
    screen.getByText(/Approved sequences and sent emails are unchanged/),
  ).toBeTruthy();
  fireEvent.click(screen.getByTestId('button-confirm-archive-individual'));
  await screen.findByRole('status');
  expect(screen.getByRole('status').textContent).toContain('Archived 145');
  expect(calls.archive.mock.calls[0][0]).toEqual({ data: { confirm: true } });
  expect(onArchived).toHaveBeenCalledOnce();
  await waitFor(() =>
    expect(
      cache.getQueryState(['/api/glyph/individual-sequences/draft-id'])
        ?.isInvalidated,
    ).toBe(true),
  );
  expect(
    cache.getQueryState(['/api/glyph/individual-sequences'])?.isInvalidated,
  ).toBe(true);
});
it('cancelling confirmation does not archive anything', () => {
  mount();
  fireEvent.click(screen.getByTestId('button-archive-individual'));
  fireEvent.click(screen.getByText('Keep drafts'));
  expect(calls.archive).not.toHaveBeenCalled();
  expect(screen.getByTestId('button-archive-individual')).toBeTruthy();
});
it('shows failures without clearing the review selection or claiming success', async () => {
  calls.archive.mockRejectedValue(new Error('Archive unavailable'));
  const { onArchived } = mount();
  fireEvent.click(screen.getByTestId('button-archive-individual'));
  fireEvent.click(screen.getByTestId('button-confirm-archive-individual'));
  await screen.findByRole('alert');
  expect(screen.queryByRole('status')).toBeNull();
  expect(onArchived).not.toHaveBeenCalled();
});
