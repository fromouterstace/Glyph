import { Router } from 'wouter';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ActivityPage from '@/pages/activity';

afterEach(() => cleanup());

const queue = {
  summary: {
    total: 3,
    emailDrafts: 1,
    emailSending: 0,
    emailUncertain: 0,
    emailFailed: 0,
    sequenceActive: 1,
    sequencePaused: 0,
    sequenceProcessing: 0,
    sequenceNeedsAttention: 0,
    individualPendingReview: 1,
  },
  reviewAccess: 'available',
  items: [
    {
      id: 'email-1',
      source: 'email',
      status: 'draft',
      recipientName: 'Manual Recipient',
      recipientEmail: 'manual@example.invalid',
      label: 'Saved email draft',
      sequenceId: null,
      stepNumber: null,
      createdAt: '2026-12-07T10:00:00.000Z',
      scheduledAt: null,
    },
    {
      id: 'enrollment-1',
      source: 'sequence',
      status: 'active',
      recipientName: 'Sequence Recipient',
      recipientEmail: 'sequence@example.invalid',
      label: 'Queue sequence',
      sequenceId: 'sequence-1',
      stepNumber: 1,
      createdAt: '2026-12-07T10:00:00.000Z',
      scheduledAt: '2026-12-08T10:00:00.000Z',
    },
    {
      id: 'draft-1',
      source: 'individual_review',
      status: 'pending_review',
      recipientName: 'Review Recipient',
      recipientEmail: 'review@example.invalid',
      label: 'Health and Beauty cohort',
      sequenceId: null,
      stepNumber: null,
      createdAt: '2026-12-07T10:00:00.000Z',
      scheduledAt: null,
    },
  ],
  pagination: { limit: 50, offset: 0, total: 3, hasMore: false },
};

vi.mock('@workspace/api-client-react', () => ({
  getListActivityQueryKey: () => ['/activity'],
  getListOutboundQueueQueryKey: () => ['/activity/outbound-queue'],
  useListActivity: () => ({
    data: { items: [], pagination: { limit: 50, offset: 0, total: 0 } },
    isLoading: false,
    isError: false,
  }),
  useListOutboundQueue: () => ({
    data: queue,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useMarkActivityRead: () => ({ isPending: false, mutate: vi.fn() }),
}));

vi.mock('@/lib/glyph', () => ({
  ago: () => 'just now',
  errorText: () => 'request failed',
  stamp: (value: string) => value,
  useInvalidateAll: () => vi.fn(),
  usePoll: () => 10_000,
  useSession: () => ({ isSignedIn: true }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

it('adds an outreach queue tab without changing the signals feed', () => {
  render(
    <Router>
      <ActivityPage />
    </Router>,
  );

  expect(
    screen.getByRole('tab', { name: 'Signals' }).getAttribute('aria-selected'),
  ).toBe('true');
  expect(screen.getByTestId('button-mark-read')).toBeTruthy();

  fireEvent.click(screen.getByRole('tab', { name: 'Outreach queue' }));
  expect(screen.getByRole('heading', { name: 'Unsent outreach' })).toBeTruthy();
  expect(screen.getByTestId('count-outbound-total').textContent).toContain('3');
  expect(screen.getByText('Saved email draft')).toBeTruthy();
  expect(screen.getByText('Step 1 · Queue sequence')).toBeTruthy();
  expect(screen.getByText('Not enrolled or authorized to send')).toBeTruthy();
  expect(screen.queryByTestId('button-mark-read')).toBeNull();
  expect(screen.queryByText('PRIVATE_QUEUE_COPY')).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'Signals' }));
  expect(screen.getByText(/does not verify/i)).toBeTruthy();
});

it('opens the outreach queue from a dashboard link', () => {
  window.history.replaceState({}, '', '/activity?tab=queue');
  render(
    <Router>
      <ActivityPage />
    </Router>,
  );

  expect(
    screen
      .getByRole('tab', { name: 'Outreach queue' })
      .getAttribute('aria-selected'),
  ).toBe('true');
  expect(screen.getByRole('heading', { name: 'Unsent outreach' })).toBeTruthy();
  window.history.replaceState({}, '', '/activity');
});
