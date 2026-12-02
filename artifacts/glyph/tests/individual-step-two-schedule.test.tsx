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
import { IndividualStepTwoSchedule } from '@/components/individual-step-two-schedule';

const calls = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getListIndividualSequencesQueryKey: () => ['/api/glyph/individual-sequences'],
  useBulkScheduleIndividualStepTwo: (options: {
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
      <IndividualStepTwoSchedule />
    </QueryClientProvider>,
  );
  return cache;
}
it('saves the selected step 2 date and refreshes pending queue data', async () => {
  calls.save.mockResolvedValue({ updatedCount: 12 });
  const cache = mount();
  cache.setQueryData(['/api/glyph/individual-sequences'], { drafts: [] });
  cache.setQueryData(['/api/glyph/individual-sequences/draft-1'], {
    draft: {},
  });
  fireEvent.click(screen.getByTestId('button-open-step-two-schedule'));
  expect(screen.getByTestId('step-two-date')).toHaveProperty(
    'value',
    '2026-12-07',
  );
  fireEvent.click(screen.getByTestId('button-confirm-step-two-schedule'));
  await screen.findByRole('status');
  expect(calls.save.mock.calls[0][0].data).toEqual({
    confirm: true,
    sendDate: '2026-12-07',
  });
  expect(screen.getByRole('status').textContent).toContain('12 pending drafts');
  expect(screen.getByRole('status').textContent).toContain(
    'nothing was approved',
  );
  await waitFor(() =>
    expect(
      cache.getQueryState(['/api/glyph/individual-sequences/draft-1'])
        ?.isInvalidated,
    ).toBe(true),
  );
});
