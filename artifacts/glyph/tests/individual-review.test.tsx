import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { IndividualReview } from '@/components/individual-review';

const h = vi.hoisted(() => ({
  edit: vi.fn(),
  approve: vi.fn(),
}));
vi.mock('wouter', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: unknown }) => (
    <a href={href} {...rest}>
      {children as never}
    </a>
  ),
}));
vi.mock('@/components/salesforce-report-enrollment-state', () => ({
  isPreview: () => false,
}));
vi.mock('@workspace/api-client-react', () => ({
  getGetIndividualSequenceQueryKey: (id: string) => ['/individual', id],
  getListIndividualSequencesQueryKey: () => ['/individual'],
  useEditIndividualSequence: () => ({ mutateAsync: h.edit, isPending: false }),
  useApproveIndividualSequence: () => ({
    mutateAsync: h.approve,
    isPending: false,
  }),
}));

const step = {
  subject: 'Hello',
  body: 'Body',
  sendDate: '2026-03-02',
  sendTime: '07:31',
};
function draft(over: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    batchId: 'b1',
    batchName: 'Spring outreach',
    leadId: '00Q000000000001',
    email: 'ana@kelpworks.io',
    firstName: 'Ana',
    lastName: 'Ruiz',
    company: 'Kelpworks',
    timeZone: 'America/Los_Angeles',
    timeZoneSource: 'fallback' as const,
    researchSummary: 'Notes',
    researchSources: ['https://kelpworks.io', 'http://bad.io'],
    steps: [step],
    revision: 3,
    status: 'pending_review' as const,
    sequenceId: null,
    enrollmentId: null,
    approvedAt: null,
    createdAt: '2026-03-01T00:00:00Z',
    ...over,
  };
}
function ui(d = draft()) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <IndividualReview data={{ draft: d, batchStatus: 'complete' }} />
    </QueryClientProvider>
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('requires saving before approving the exact saved revision', async () => {
  h.edit.mockImplementation(async ({ data }) =>
    draft({ revision: 4, steps: data.steps }),
  );
  h.approve.mockResolvedValue({
    draft: draft({ revision: 4, status: 'approved' }),
    alreadyApproved: false,
  });
  render(ui());
  expect(screen.getByTestId('text-timezone').textContent).toContain('UTC-08');
  expect(screen.queryByTestId('link-source-1')).toBeNull();
  fireEvent.click(screen.getByTestId('checkbox-permission'));
  fireEvent.change(screen.getByTestId('input-subject-0'), {
    target: { value: 'Edited' },
  });
  const approve = screen.getByTestId(
    'button-approve-draft',
  ) as HTMLButtonElement;
  expect(
    (screen.getByTestId('checkbox-permission') as HTMLInputElement).checked,
  ).toBe(false);
  expect(approve.disabled).toBe(true);
  fireEvent.click(screen.getByTestId('button-save-draft'));
  await waitFor(() =>
    expect(h.edit).toHaveBeenCalledWith({
      id: 'd1',
      data: { revision: 3, steps: [{ ...step, subject: 'Edited' }] },
    }),
  );
  await screen.findByText('Saved revision 4.');
  fireEvent.click(screen.getByTestId('checkbox-permission'));
  fireEvent.click(screen.getByTestId('button-approve-draft'));
  await waitFor(() =>
    expect(h.approve).toHaveBeenCalledWith({
      id: 'd1',
      data: { revision: 4, permissionConfirmed: true },
    }),
  );
});

it('keeps edits through refetches and resets for a different draft', () => {
  const { rerender } = render(ui());
  fireEvent.change(screen.getByTestId('input-body-0'), {
    target: { value: 'Mine' },
  });
  rerender(ui(draft({ researchSummary: 'refetched' })));
  expect(
    (screen.getByTestId('input-body-0') as HTMLTextAreaElement).value,
  ).toBe('Mine');
  rerender(ui(draft({ id: 'd2', steps: [{ ...step, body: 'Other' }] })));
  expect(
    (screen.getByTestId('input-body-0') as HTMLTextAreaElement).value,
  ).toBe('Other');
});
it('loads a newer saved revision when the current draft has no local edits', async () => {
  h.approve.mockResolvedValue({
    draft: draft({ revision: 4, status: 'approved' }),
    alreadyApproved: false,
  });
  const { rerender } = render(ui());
  fireEvent.click(screen.getByTestId('checkbox-permission'));
  rerender(
    ui(
      draft({
        revision: 4,
        steps: [{ ...step, sendDate: '2026-12-03' }],
      }),
    ),
  );
  await waitFor(() =>
    expect(screen.getByTestId('input-date-0')).toHaveProperty(
      'value',
      '2026-12-03',
    ),
  );
  expect(
    (screen.getByTestId('checkbox-permission') as HTMLInputElement).checked,
  ).toBe(false);
  expect(screen.getByTestId('text-review-note').textContent).toContain(
    'newer saved revision',
  );
  fireEvent.click(screen.getByTestId('checkbox-permission'));
  expect(
    (screen.getByTestId('checkbox-permission') as HTMLInputElement).checked,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('button-approve-draft'));
  await waitFor(() =>
    expect(h.approve).toHaveBeenCalledWith({
      id: 'd1',
      data: { revision: 4, permissionConfirmed: true },
    }),
  );
});
