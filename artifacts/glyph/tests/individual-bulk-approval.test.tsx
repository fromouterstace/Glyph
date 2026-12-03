import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IndividualBulkApproval } from '@/components/individual-bulk-approval';
import {
  approveCandidateSnapshot,
  loadApprovalCandidates,
} from '@/lib/individual-bulk-approval';

const calls = vi.hoisted(() => ({
  list: vi.fn(),
  approve: vi.fn(),
  preview: false,
}));
vi.mock('@workspace/api-client-react', () => ({
  listIndividualSequences: calls.list,
  approveIndividualSequence: calls.approve,
}));
vi.mock('@/components/salesforce-report-enrollment-state', () => ({
  isPreview: () => calls.preview,
}));
const candidate = (id: string, revision = 1) => ({
  id,
  revision,
  company: `Company ${id}`,
  email: `${id}@example.invalid`,
  stepCount: 3,
});
const draft = (id: string) => ({
  ...candidate(id),
  status: 'pending_review',
  steps: [{}, {}, {}],
});
const page = (ids: string[], nextOffset: number | null = null) => ({
  drafts: ids.map(draft),
  nextOffset,
});
function mount() {
  const cache = new QueryClient();
  cache.setQueryData(['/api/glyph/individual-sequences'], {});
  cache.setQueryData(['/api/glyph/sequences'], {});
  const view = render(
    <QueryClientProvider client={cache}>
      <IndividualBulkApproval />
    </QueryClientProvider>,
  );
  return { ...view, cache };
}
beforeEach(() => {
  calls.preview = false;
  calls.list.mockReset().mockResolvedValue(page(['first', 'second']));
  calls.approve.mockReset().mockResolvedValue({ alreadyApproved: false });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('loads all pages and requires explicit contact/send consent before exact-revision approvals', async () => {
  calls.list
    .mockResolvedValueOnce(page(['first'], 25))
    .mockResolvedValueOnce(page(['second']));
  const { cache } = mount();
  fireEvent.click(
    screen.getByRole('button', { name: 'Review all pending for approval' }),
  );
  await screen.findByText('2 pending drafts, 6 email steps');
  expect(calls.list.mock.calls.map(([params]) => params.offset)).toEqual([
    0, 25,
  ]);
  expect(calls.approve).not.toHaveBeenCalled();
  const button = screen.getByRole('button', {
    name: 'Approve 2 drafts and activate sending',
  });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(button);
  await screen.findByText(
    'Approved 2; already approved 0; not confirmed approved 0.',
  );
  expect(calls.approve.mock.calls).toEqual([
    ['first', { revision: 1, permissionConfirmed: true }],
    ['second', { revision: 1, permissionConfirmed: true }],
  ]);
  await waitFor(() =>
    expect(cache.getQueryState(['/api/glyph/sequences'])?.isInvalidated).toBe(
      true,
    ),
  );
});

it('blocks preparation and approval in Preview', () => {
  calls.preview = true;
  mount();
  const button = screen.getByRole('button', {
    name: 'Review all pending for approval',
  });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(calls.list).not.toHaveBeenCalled();
  expect(calls.approve).not.toHaveBeenCalled();
});

it('stops at a failed approval with partial progress and never retries it', async () => {
  calls.approve
    .mockResolvedValueOnce({ alreadyApproved: false })
    .mockRejectedValueOnce(new Error('Revision changed'));
  const outcome = await approveCandidateSnapshot(
    [candidate('first', 7), candidate('second'), candidate('third')],
    () => false,
    vi.fn(),
  );
  expect(outcome).toMatchObject({
    approved: 1,
    remaining: 2,
    failed: candidate('second'),
  });
  expect(calls.approve).toHaveBeenCalledTimes(2);
  expect(calls.approve.mock.calls[0][1].revision).toBe(7);
});

it('honors stop between requests, counts prior approvals and never adds unseen drafts', async () => {
  let stopped = false;
  calls.approve.mockResolvedValue({ alreadyApproved: true });
  const outcome = await approveCandidateSnapshot(
    [candidate('first'), candidate('second')],
    () => stopped,
    () => {
      stopped = true;
    },
  );
  expect(outcome).toEqual({ approved: 0, alreadyApproved: 1, remaining: 1 });
  expect(calls.approve).toHaveBeenCalledTimes(1);
});

it('rejects a changing or incomplete queue before approving anything', async () => {
  calls.list
    .mockResolvedValueOnce(page(['first'], 25))
    .mockResolvedValueOnce(page(['first']));
  await expect(
    loadApprovalCandidates(new AbortController().signal),
  ).rejects.toThrow('queue changed');
  calls.list.mockResolvedValue(page(['first'], 0));
  await expect(
    loadApprovalCandidates(new AbortController().signal),
  ).rejects.toThrow('fully loaded');
  expect(calls.approve).not.toHaveBeenCalled();
});

it('cancel clears consent and a new review uses fresh revisions', async () => {
  mount();
  fireEvent.click(
    screen.getByRole('button', { name: 'Review all pending for approval' }),
  );
  await screen.findByRole('checkbox');
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Review all pending for approval' }),
  );
  const checkbox = await screen.findByRole('checkbox');
  expect((checkbox as HTMLInputElement).checked).toBe(false);
  expect(calls.approve).not.toHaveBeenCalled();
});

it('leaving the component stops subsequent approvals without cancelling the in-flight request', async () => {
  let finish!: (value: { alreadyApproved: boolean }) => void;
  calls.approve.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = mount();
  fireEvent.click(
    screen.getByRole('button', { name: 'Review all pending for approval' }),
  );
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Approve 2 drafts and activate sending',
    }),
  );
  await waitFor(() => expect(calls.approve).toHaveBeenCalledTimes(1));
  view.unmount();
  finish({ alreadyApproved: false });
  await waitFor(() =>
    expect(
      view.cache.getQueryState(['/api/glyph/sequences'])?.isInvalidated,
    ).toBe(true),
  );
  expect(calls.approve).toHaveBeenCalledTimes(1);
});

it('shows a failed request as uncertain and requires a fresh snapshot', async () => {
  calls.approve.mockRejectedValue(new Error('Network failure'));
  mount();
  fireEvent.click(
    screen.getByRole('button', { name: 'Review all pending for approval' }),
  );
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Approve 2 drafts and activate sending',
    }),
  );
  await screen.findByRole('alert');
  expect(screen.getByRole('alert').textContent).toContain('may have succeeded');
  expect(calls.approve).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('checkbox')).toBeNull();
});
