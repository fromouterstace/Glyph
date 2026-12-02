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
import { IndividualBulkSchedule } from '@/components/individual-bulk-schedule';

const calls = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getListIndividualSequencesQueryKey: () => ['/api/glyph/individual-sequences'],
  useBulkScheduleIndividualSequences: (options: {
    mutation: { onSuccess: (value: { updatedCount: number }) => Promise<void> };
  }) => useMutation({ mutationFn: calls.save, ...options.mutation }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function mount() {
  const cache = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={cache}>
      <IndividualBulkSchedule />
    </QueryClientProvider>,
  );
  return cache;
}
it('confirms exact local dates once, then invalidates list and detail caches', async () => {
  calls.save.mockResolvedValue({ updatedCount: 179 });
  const cache = mount();
  cache.setQueryData(['/api/glyph/individual-sequences'], { drafts: [] });
  cache.setQueryData(['/api/glyph/individual-sequences/draft-1'], {
    draft: {},
  });
  fireEvent.click(screen.getByTestId('button-open-bulk-schedule'));
  expect(screen.getByTestId('bulk-date-0')).toHaveProperty(
    'value',
    '2026-12-03',
  );
  fireEvent.click(screen.getByTestId('button-confirm-bulk-schedule'));
  await screen.findByRole('status');
  expect(calls.save.mock.calls[0][0].data).toEqual({
    confirm: true,
    steps: [
      { sendDate: '2026-12-03', sendTime: '07:31' },
      { sendDate: '2026-12-07', sendTime: '07:31' },
      { sendDate: '2026-12-09', sendTime: '07:31' },
    ],
  });
  expect(screen.getByRole('status').textContent).toContain('Updated 179');
  await waitFor(() =>
    expect(
      cache.getQueryState(['/api/glyph/individual-sequences/draft-1'])
        ?.isInvalidated,
    ).toBe(true),
  );
});
it('blocks an out-of-order schedule before it reaches the API', () => {
  mount();
  fireEvent.click(screen.getByTestId('button-open-bulk-schedule'));
  fireEvent.change(screen.getByTestId('bulk-date-1'), {
    target: { value: '2026-12-02' },
  });
  expect(
    (screen.getByTestId('button-confirm-bulk-schedule') as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(calls.save).not.toHaveBeenCalled();
});
