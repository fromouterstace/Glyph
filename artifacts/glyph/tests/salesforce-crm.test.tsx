import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  CrmPage,
  CrmRecord,
  SalesforceCrmPage,
  SalesforceCrmRecord,
} from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  sf: undefined as SalesforceCrmPage | undefined,
  sfError: false,
  native: undefined as CrmPage | undefined,
  admin: false,
  sfCalls: vi.fn(),
  sync: vi.fn(),
  refetch: vi.fn(),
  save: vi.fn(),
  enroll: vi.fn(),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/glyph', () => ({
  usePoll: () => 10_000,
  errorText: () => 'Server said no.',
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListSalesforceCrmRecords: (params: unknown) => {
    h.sfCalls(params);
    return {
      data: h.sf,
      isLoading: false,
      isError: h.sfError,
      isFetching: false,
      error: null,
      refetch: h.refetch,
    };
  },
  useRequestSalesforceCrmSync: () => ({
    mutate: h.sync,
    isPending: false,
    isSuccess: false,
    isError: false,
  }),
  useGetSystemAccess: () => ({ data: { isSystemAdmin: h.admin } }),
  useListCrmRecords: () => ({
    data: h.native,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useCreateCrmLead: () => ({ mutate: vi.fn(), isPending: false }),
  useImportCrmLeads: () => ({ mutate: vi.fn(), isPending: false }),
  useListSequences: () => ({ data: { sequences: [] }, isLoading: false }),
  useEnrollSequenceContacts: () => ({ mutate: h.enroll, isPending: false }),
  useUpdateCrmRecord: () => ({
    mutate: h.save,
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}));
import { CrmWorkspace } from '../src/components/crm-workspace';

const opp = (o: Partial<SalesforceCrmRecord> = {}): SalesforceCrmRecord => ({
  id: '006A',
  objectType: 'Opportunity',
  name: 'Northwind renewal',
  email: null,
  company: 'Northwind',
  stage: 'Prospecting',
  amount: '0',
  currency: null,
  closeDate: '2025-01-01',
  converted: null,
  optedOut: null,
  modifiedAt: null,
  syncedAt: '2025-01-01T00:00:00Z',
  ...o,
});
const sfPage = (
  items: SalesforceCrmRecord[],
  o: Partial<SalesforceCrmPage> = {},
): SalesforceCrmPage => ({
  items,
  total: items.length,
  offset: 0,
  limit: 50,
  stages: ['Prospecting', 'Closed Won'],
  sync: {
    phase: 'ready',
    processed: items.length,
    expected: items.length,
    lastSuccessAt: '2025-01-01T00:00:00Z',
    nextSyncAt: null,
    error: null,
    omittedFields: [],
  },
  ...o,
});
const nativeRec = (o: Partial<CrmRecord> = {}): CrmRecord => ({
  contactId: 'c1',
  name: 'Ada Byron',
  email: 'ada@analytic.test',
  company: 'Analytic',
  salesforceLeadId: null,
  stage: 'Sales Opportunity',
  automaticStage: null,
  manual: true,
  closedOutcome: null,
  notes: 'Owner note',
  sent: 0,
  opens: 0,
  clicks: 0,
  replies: 0,
  booked: 0,
  lastContactAt: null,
  updatedAt: null,
  ...o,
});
const view = (section: 'leads' | 'opportunities' = 'opportunities') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CrmWorkspace section={section} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.stubEnv('DEV', false);
  vi.clearAllMocks();
  Object.assign(h, {
    sf: sfPage([
      opp(),
      opp({
        id: '006B',
        name: 'Northwind expansion',
        amount: '1200.5',
        currency: 'EUR',
      }),
    ]),
    sfError: false,
    admin: false,
    native: { items: [nativeRec()], total: 1, offset: 0, limit: 50 },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  cleanup();
  vi.useRealTimers();
});

it('defaults both pages to Salesforce and switches to Glyph records', () => {
  view('leads');
  expect(
    screen.getByTestId('tab-source-salesforce').getAttribute('aria-selected'),
  ).toBe('true');
  expect(h.sfCalls).toHaveBeenLastCalledWith({ section: 'leads', offset: 0 });
  fireEvent.click(screen.getByTestId('tab-source-glyph'));
  expect(screen.getByTestId('button-lead-add')).toBeTruthy();
  cleanup();
  view('opportunities');
  expect(h.sfCalls).toHaveBeenLastCalledWith({
    section: 'opportunities',
    offset: 0,
  });
});
it('explains Preview cached records and prevents requesting a refresh with no worker', () => {
  vi.stubEnv('DEV', true);
  h.admin = true;
  view('leads');
  expect(screen.getByTestId('text-sf-sync-phase').textContent).toContain(
    'Preview: automatic sync paused',
  );
  expect(
    screen.getByText(
      /Salesforce syncing and refresh run only in published Glyph/,
    ),
  ).toBeTruthy();
  expect(screen.getByTestId('button-sf-sync').hasAttribute('disabled')).toBe(
    true,
  );
  fireEvent.click(screen.getByTestId('button-sf-sync'));
  expect(h.sync).not.toHaveBeenCalled();
});

it('shows same-account opportunities separately with zero amount and exact close day', () => {
  view();
  expect(screen.getByTestId('row-sf-006A')).toBeTruthy();
  expect(screen.getByTestId('row-sf-006B')).toBeTruthy();
  expect(screen.getByTestId('text-sf-amount-006A').textContent).toBe('0');
  expect(screen.getByTestId('text-sf-amount-006A').textContent).not.toContain(
    '$',
  );
  expect(screen.getByTestId('text-sf-amount-006B').textContent).toContain(
    'EUR',
  );
  expect(screen.getByTestId('text-sf-close-006A').textContent).toBe(
    'Close Jan 1, 2025',
  );
  expect(screen.getAllByText('Salesforce stage').length).toBeGreaterThan(0);
});

it('opens a read-only record with no edit or enroll controls', () => {
  view('leads');
  fireEvent.click(screen.getByTestId('row-sf-006A'));
  expect(screen.getByTestId('panel-sf-record')).toBeTruthy();
  expect(screen.getByTestId('text-sf-readonly')).toBeTruthy();
  expect(screen.getByTestId('text-sf-detail-stage').textContent).toBe(
    'Prospecting',
  );
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByTestId('button-crm-save')).toBeNull();
  expect(h.save).not.toHaveBeenCalled();
  expect(h.enroll).not.toHaveBeenCalled();
});

it('searches the full directory live, filters stages, and paginates', () => {
  vi.useFakeTimers();
  h.sf = sfPage([opp()], { total: 130 });
  view();
  fireEvent.click(screen.getByTestId('button-opportunities-next'));
  expect(h.sfCalls).toHaveBeenLastCalledWith({
    section: 'opportunities',
    offset: 50,
  });
  fireEvent.change(screen.getByTestId('select-sf-stage'), {
    target: { value: 'Closed Won' },
  });
  expect(h.sfCalls).toHaveBeenLastCalledWith({
    section: 'opportunities',
    offset: 0,
    stage: 'Closed Won',
  });
  const input = screen.getByTestId('input-sf-search') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'north' } });
  expect(input.value).toBe('north');
  expect(input.disabled).toBe(false);
  act(() => vi.advanceTimersByTime(350));
  expect(h.sfCalls).toHaveBeenLastCalledWith({
    section: 'opportunities',
    offset: 0,
    search: 'north',
    stage: 'Closed Won',
  });
});

it('shows sync progress, omissions, and errors without hiding retained rows', () => {
  h.sf = sfPage([opp()], {
    sync: {
      phase: 'error',
      processed: 1,
      expected: 400,
      lastSuccessAt: null,
      nextSyncAt: null,
      error: 'Salesforce session expired.',
      omittedFields: ['Amount'],
    },
  });
  view();
  expect(screen.getByTestId('text-sf-sync-error').textContent).toContain(
    'Salesforce session expired.',
  );
  expect(screen.getByTestId('text-sf-sync-progress').textContent).toContain(
    '1 of 400',
  );
  expect(screen.getByTestId('text-sf-sync-last').textContent).toBe(
    'No complete sync yet',
  );
  expect(screen.getByTestId('text-sf-omitted').textContent).toContain('Amount');
  expect(screen.getByTestId('row-sf-006A')).toBeTruthy();
  expect(screen.queryByTestId('button-sf-sync')).toBeNull();
});

it('lets admins request a sync retry and keeps rows on fetch error', () => {
  h.admin = true;
  h.sfError = true;
  view();
  fireEvent.click(screen.getByTestId('button-sf-sync'));
  expect(h.sync).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('text-sf-fetch-error')).toBeTruthy();
  expect(screen.getByTestId('row-sf-006B')).toBeTruthy();
});

it('native opportunities stay editable only for their owner', () => {
  view();
  fireEvent.click(screen.getByTestId('tab-source-glyph'));
  fireEvent.click(screen.getByText('Ada Byron'));
  expect(screen.getByTestId('panel-crm-editor')).toBeTruthy();
  cleanup();
  h.native = {
    items: [nativeRec({ canEdit: false })],
    total: 1,
    offset: 0,
    limit: 50,
  };
  view();
  fireEvent.click(screen.getByTestId('tab-source-glyph'));
  fireEvent.click(screen.getByText('Ada Byron'));
  expect(screen.getByTestId('panel-crm-readonly')).toBeTruthy();
  expect(screen.queryByTestId('button-crm-save')).toBeNull();
});

it('drops a selected record once a refreshed directory removes it, keeps rows on refresh error', () => {
  const qc = new QueryClient();
  const ui = () => (
    <QueryClientProvider client={qc}>
      <CrmWorkspace section="opportunities" />
    </QueryClientProvider>
  );
  const { rerender } = render(ui());
  fireEvent.click(screen.getByTestId('row-sf-006A'));
  expect(screen.getByTestId('panel-sf-record')).toBeTruthy();
  h.sfError = true;
  rerender(ui());
  expect(screen.getByTestId('text-sf-fetch-error')).toBeTruthy();
  expect(screen.getByTestId('row-sf-006B')).toBeTruthy();
  expect(screen.getByTestId('panel-sf-record')).toBeTruthy();
  h.sfError = false;
  h.sf = sfPage([opp({ id: '006B', name: 'Northwind expansion' })]);
  rerender(ui());
  expect(screen.queryByTestId('row-sf-006A')).toBeNull();
  expect(screen.queryByTestId('panel-sf-record')).toBeNull();
  expect(screen.getByTestId('row-sf-006B')).toBeTruthy();
});
