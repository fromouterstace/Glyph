import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CrmPage, CrmRecord } from '@workspace/api-client-react';

const h = vi.hoisted(() => ({
  data: undefined as CrmPage | undefined,
  loading: false,
  error: false,
  calls: vi.fn(),
  mutate: vi.fn(),
  saveError: false,
  toast: vi.fn(),
  enroll: vi.fn(),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/lib/glyph', () => ({
  usePoll: () => 10_000,
  errorText: () => 'Server said no.',
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListCrmRecords: (params: unknown) => {
    h.calls(params);
    return {
      data: h.data,
      isLoading: h.loading,
      isError: h.error,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    };
  },
  useCreateCrmLead: () => ({
    mutate: vi.fn(),
    isPending: false,
    isError: false,
  }),
  useImportCrmLeads: () => ({ mutate: vi.fn(), isPending: false }),
  useListSequences: () => ({
    data: { sequences: [{ id: 's1', name: 'Follow-up', status: 'active' }] },
    isLoading: false,
    isError: false,
  }),
  useEnrollSequenceContacts: () => ({ mutate: h.enroll, isPending: false }),
  useUpdateCrmRecord: () => ({
    mutate: h.mutate,
    reset: vi.fn(),
    isPending: false,
    isError: h.saveError,
    isSuccess: false,
    error: null,
  }),
}));
import { CrmWorkspace } from '../src/components/crm-workspace';

const rec = (o: Partial<CrmRecord> = {}): CrmRecord => ({
  contactId: 'c1',
  name: 'Ada Byron',
  email: 'ada@analytic.test',
  company: 'Analytic',
  salesforceLeadId: null,
  stage: 'GTM Lead',
  automaticStage: 'GTM Lead',
  manual: false,
  closedOutcome: null,
  notes: '',
  sent: 2,
  opens: 1,
  clicks: 0,
  replies: 0,
  booked: 0,
  lastContactAt: null,
  updatedAt: null,
  ...o,
});
const page = (items: CrmRecord[], total = items.length): CrmPage => ({
  items,
  total,
  offset: 0,
  limit: 50,
});
const qc = new QueryClient();
const view = (section: 'leads' | 'opportunities' = 'leads') =>
  render(
    <QueryClientProvider client={qc}>
      <CrmWorkspace defaultSource="glyph" section={section} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  h.mutate.mockReset();
  Object.assign(h, {
    data: page([rec()]),
    loading: false,
    error: false,
    saveError: false,
  });
});
it('shared leads are view-only and cannot be selected for enrollment', () => {
  h.data = page([rec({ canEdit: false, notes: 'Shared business note' })]);
  view();
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.click(screen.getByText('Ada Byron'));
  expect(screen.getByTestId('panel-crm-readonly')).toBeTruthy();
  expect(screen.getByText('Shared business note')).toBeTruthy();
  expect(screen.queryByTestId('button-crm-save')).toBeNull();
  expect(h.mutate).not.toHaveBeenCalled();
  expect(h.enroll).not.toHaveBeenCalled();
});
it('shows the synced Salesforce Lead ID on the Glyph lead row', () => {
  h.data = page([rec({ salesforceLeadId: '00Q000000000001AAA' })]);
  view();
  expect(
    screen.getByTestId('text-salesforce-lead-id-c1').textContent,
  ).toContain('00Q000000000001AAA');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('renders both sections with titles and caveat', () => {
  view('opportunities');
  expect(screen.getByRole('heading', { name: 'Opportunities' })).toBeTruthy();
  expect(h.calls).toHaveBeenLastCalledWith({
    section: 'opportunities',
    offset: 0,
  });
  cleanup();
  view('leads');
  expect(screen.getByRole('heading', { name: 'Leads' })).toBeTruthy();
  expect(screen.getByText(/does not identify an individual/)).toBeTruthy();
});

it('enrolls a selected lead using its contact identity without opening the editor', () => {
  view('leads');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ada Byron' }));
  expect(screen.getByTestId('text-selected-count').textContent).toContain(
    '1/50',
  );
  fireEvent.change(screen.getByTestId('select-enroll-sequence'), {
    target: { value: 's1' },
  });
  fireEvent.click(screen.getByTestId('button-enroll-contacts'));
  expect(h.enroll.mock.calls[0][0]).toEqual({
    id: 's1',
    data: { contactIds: ['c1'] },
  });
});

it('shows loading, error, and empty states', () => {
  h.loading = true;
  view();
  expect(screen.getByTestId('state-loading')).toBeTruthy();
  cleanup();
  Object.assign(h, { loading: false, error: true });
  view();
  expect(screen.getByTestId('state-error')).toBeTruthy();
  cleanup();
  Object.assign(h, { error: false, data: page([]) });
  view();
  expect(screen.getByTestId('state-empty')).toBeTruthy();
  expect(screen.getByTestId('button-lead-add')).toBeTruthy();
  expect(screen.getByTestId('button-lead-import')).toBeTruthy();
  cleanup();
  view('opportunities');
  expect(screen.queryByTestId('button-lead-add')).toBeNull();
});

it('saves exact stage with required outcome', () => {
  view();
  fireEvent.click(screen.getByTestId('row-crm-c1'));
  fireEvent.change(screen.getByTestId('select-crm-stage'), {
    target: { value: 'Closed Opportunity' },
  });
  const save = screen.getByTestId('button-crm-save') as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByTestId('radio-crm-outcome-won'));
  fireEvent.click(save);
  expect(h.mutate.mock.calls[0][0]).toEqual({
    contactId: 'c1',
    data: { stage: 'Closed Opportunity', closedOutcome: 'Won', notes: '' },
  });
});

it('closes the editor after a successful save, not after a failure', () => {
  h.mutate.mockImplementation((_v, o: { onSuccess: () => void }) => {
    if (!h.saveError) o.onSuccess();
  });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  h.saveError = true;
  const { rerender } = view();
  fireEvent.click(screen.getByTestId('row-crm-c1'));
  fireEvent.change(screen.getByTestId('input-crm-notes'), {
    target: { value: 'x' },
  });
  fireEvent.click(screen.getByTestId('button-crm-save'));
  expect(screen.getByTestId('panel-crm-editor')).toBeTruthy();
  expect(h.toast).not.toHaveBeenCalled();
  h.saveError = false;
  rerender(
    <QueryClientProvider client={qc}>
      <CrmWorkspace defaultSource="glyph" section="leads" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByTestId('button-crm-save'));
  expect(spy).toHaveBeenCalledWith({ queryKey: ['/api/glyph/crm'] });
  expect(screen.queryByTestId('panel-crm-editor')).toBeNull();
  expect(h.toast).toHaveBeenCalledWith({
    title: 'CRM record saved',
    description: 'Automatic classification restored.',
  });
});

it('returns a manual record to automatic mode', () => {
  h.data = page([
    rec({ manual: true, stage: 'Sales Opportunity', notes: 'n' }),
  ]);
  view();
  fireEvent.click(screen.getByTestId('row-crm-c1'));
  fireEvent.click(screen.getByTestId('button-crm-auto'));
  expect(h.mutate.mock.calls[0][0].data).toEqual({
    stage: null,
    closedOutcome: null,
    notes: 'n',
  });
});

it('keeps edits after failed save and across polling', () => {
  h.saveError = true;
  const { rerender } = view();
  fireEvent.click(screen.getByTestId('row-crm-c1'));
  const notes = screen.getByTestId('input-crm-notes') as HTMLTextAreaElement;
  fireEvent.change(notes, { target: { value: 'draft text' } });
  expect(screen.getByTestId('text-crm-save-error')).toBeTruthy();
  h.data = page([rec({ notes: 'server copy', opens: 9 })]);
  rerender(
    <QueryClientProvider client={qc}>
      <CrmWorkspace defaultSource="glyph" section="leads" />
    </QueryClientProvider>,
  );
  expect(
    (screen.getByTestId('input-crm-notes') as HTMLTextAreaElement).value,
  ).toBe('draft text');
});

it('searches, filters by exact stage, and paginates', () => {
  vi.useFakeTimers();
  h.data = page([rec()], 120);
  view();
  fireEvent.click(screen.getByTestId('button-leads-next'));
  expect(h.calls).toHaveBeenLastCalledWith({ section: 'leads', offset: 50 });
  fireEvent.change(screen.getByTestId('select-crm-filter'), {
    target: { value: 'Sales Lead' },
  });
  fireEvent.change(screen.getByTestId('input-crm-search'), {
    target: { value: 'ada' },
  });
  act(() => vi.advanceTimersByTime(350));
  expect(h.calls).toHaveBeenLastCalledWith({
    section: 'leads',
    offset: 0,
    search: 'ada',
    stage: 'Sales Lead',
  });
});
