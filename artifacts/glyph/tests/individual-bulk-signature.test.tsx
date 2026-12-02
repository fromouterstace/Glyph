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
import { IndividualBulkSignature } from '@/components/individual-bulk-signature';

const calls = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getListIndividualSequencesQueryKey: () => ['/api/glyph/individual-sequences'],
  useAppendSignatureToIndividualSequences: (options: {
    mutation: {
      onSuccess: () => Promise<void>;
    };
  }) => useMutation({ mutationFn: calls.save, ...options.mutation }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('requires confirmation, appends the fixed signature and refreshes queue data', async () => {
  calls.save.mockResolvedValue({ updatedDraftCount: 1, updatedEmailCount: 2 });
  const cache = new QueryClient();
  render(
    <QueryClientProvider client={cache}>
      <IndividualBulkSignature />
    </QueryClientProvider>,
  );
  cache.setQueryData(['/api/glyph/individual-sequences'], { drafts: [] });
  fireEvent.click(screen.getByTestId('button-open-bulk-signature'));
  expect(calls.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('button-confirm-bulk-signature'));
  await waitFor(() =>
    expect(calls.save.mock.calls[0]?.[0]).toEqual({
      data: { confirm: true },
    }),
  );
  expect((await screen.findByRole('status')).textContent).toContain(
    'Updated 2 emails across 1 pending draft',
  );
  await waitFor(() =>
    expect(
      cache.getQueryState(['/api/glyph/individual-sequences'])?.isInvalidated,
    ).toBe(true),
  );
});
