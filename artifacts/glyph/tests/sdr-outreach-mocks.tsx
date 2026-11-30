import { vi } from 'vitest';
import type { SdrOutreachDraft } from '@workspace/api-client-react';

type Opts = {
  mutation?: {
    onSuccess?: (d: unknown) => void;
    onError?: (e: unknown) => void;
  };
};
export interface MockMutation {
  mutate: ReturnType<typeof vi.fn>;
  opts: Opts;
}

export const api = {
  draft: null as SdrOutreachDraft | null,
  automation: null as unknown,
  contacts: [] as {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  }[],
  m: {} as Record<string, MockMutation>,
};

export function resetApi() {
  api.draft = null;
  api.automation = null;
  api.contacts = [];
  api.m = {};
}

function mutation(name: string) {
  return (opts: Opts) => {
    const prev = api.m[name];
    const mutate = prev?.mutate ?? vi.fn();
    api.m[name] = { mutate, opts };
    return { mutate, isPending: false };
  };
}

function query(data: () => unknown) {
  const refetch = vi.fn();
  return () => ({
    data: data(),
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch,
  });
}

export function apiModule() {
  return {
    getGetSdrAutomationQueryKey: () => ['/api/glyph/sdr/automation'],
    getGetSdrDraftQueryKey: (id: string) => [`/api/glyph/sdr/drafts/${id}`],
    getListSdrDraftsQueryKey: () => ['/api/glyph/sdr/drafts'],
    getListContactsQueryKey: () => ['/api/glyph/contacts'],
    useGetSdrAutomation: query(() => api.automation),
    useGetSdrDraft: query(() => api.draft),
    useListSdrDrafts: query(() => []),
    useListContacts: query(() => ({
      contacts: api.contacts,
      offset: 0,
      limit: 50,
      total: api.contacts.length,
    })),
    useUpdateSdrAutomation: mutation('automation'),
    useUpdateSdrDraft: mutation('update'),
    useRetrySdrDraft: mutation('retry'),
    usePreviewSdrDraft: mutation('preview'),
    useApproveSdrDraft: mutation('approve'),
    useEnrollSdrDraft: mutation('enroll'),
  };
}

export function makeDraft(
  over: Partial<SdrOutreachDraft> = {},
): SdrOutreachDraft {
  const step = (n: number) => ({
    subject: 'Subject 1',
    body: `Body ${n}`,
    bodyHtml: `<p>Body ${n}</p>`,
    delayHours: n === 1 ? 0 : 48,
  });
  return {
    id: 'd1',
    domain: 'northwind.io',
    status: 'draft',
    revision: 3,
    steps: [step(1), step(2), step(3)],
    sources: [
      {
        url: 'https://northwind.io/news',
        title: 'Launch post',
        verification: 'page_verified',
        observedAt: '2025-01-02T00:00:00Z',
      },
      {
        url: 'javascript:alert(1)',
        title: 'Apollo profile',
        verification: 'provider_reported',
        observedAt: '2025-01-02T00:00:00Z',
      },
    ],
    skillIds: ['sales:account-research', 'sales:draft-outreach'],
    skillRevision: 'abc1234567890',
    recipientIds: ['c1'],
    approvedAt: null,
    sequenceId: null,
    error: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-02T00:00:00Z',
    ...over,
  };
}

export const PREVIEW = {
  revision: 3,
  previewToken: 'a'.repeat(64),
  recipients: [
    { contactId: 'c1', name: 'Ada Park', email: 'ada@northwind.io' },
    { contactId: 'c2', name: 'Ben Ito', email: 'ben@northwind.io' },
  ],
  contactId: 'c1',
  steps: [
    { subject: 'Hi Ada', body: 'Resolved 1', delayHours: 0 },
    { subject: 'Following up', body: 'Resolved 2', delayHours: 48 },
    { subject: 'Last note', body: 'Resolved 3', delayHours: 72 },
  ],
  notice: 'Send times are targets.',
};
