import { Router } from 'wouter';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import IndividualSequencesPage from '@/pages/sequences-individual';

vi.mock('@workspace/api-client-react', () => ({
  getGetIndividualSequenceQueryKey: () => ['/individual'],
  getListIndividualSequencesQueryKey: () => ['/individual'],
  useGetIndividualSequence: () => ({ isLoading: false }),
  useListIndividualSequences: () => ({
    data: { drafts: [], nextOffset: null, notifications: [] },
    isLoading: false,
    isError: false,
    isSuccess: true,
  }),
}));
vi.mock('@/components/bits', () => ({
  EmptyState: () => null,
  ErrorState: () => null,
  SectionHead: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock('@/components/individual-review', () => ({
  IndividualReview: () => null,
}));
vi.mock('@/components/individual-archive', () => ({
  IndividualArchive: () => null,
}));
vi.mock('@/components/individual-bulk-approval', () => ({
  IndividualBulkApproval: () => <div>Bulk approval control</div>,
}));
vi.mock('@/components/individual-draft-import', () => ({
  IndividualDraftImport: () => null,
}));
vi.mock('@/lib/glyph', () => ({ errorText: () => '', stamp: () => '' }));
vi.mock('@/lib/individual-sequences', () => ({
  fullName: () => '',
  isForbidden: () => false,
  notificationState: () => 'sent',
  zoneLabel: () => '',
}));

it('keeps approval while omitting the three bulk editing panels', () => {
  render(
    <Router>
      <IndividualSequencesPage />
    </Router>,
  );
  expect(screen.getByText('Bulk approval control')).toBeTruthy();
  expect(screen.queryByText('Add signature to pending drafts')).toBeNull();
  expect(screen.queryByText('Bulk schedule step 2')).toBeNull();
  expect(screen.queryByText('Bulk schedule pending drafts')).toBeNull();
});
