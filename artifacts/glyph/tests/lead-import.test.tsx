import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  CrmLeadImportResult,
  CrmLeadImportRow,
} from '@workspace/api-client-react';

type Cb = { onSuccess?: (r: unknown) => void; onError?: (e: unknown) => void };
const h = vi.hoisted(() => ({
  create: vi.fn(),
  imp: vi.fn(),
  createError: false,
  createPending: false,
  toast: vi.fn(),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/lib/glyph', () => ({
  usePoll: () => 10_000,
  errorText: () => 'Server said no.',
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  useListCrmRecords: () => ({
    data: { items: [], total: 0, offset: 0, limit: 50 },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useUpdateCrmRecord: () => ({ mutate: vi.fn() }),
  useCreateCrmLead: () => ({
    mutate: h.create,
    isPending: h.createPending,
    isError: h.createError,
    error: null,
  }),
  useImportCrmLeads: () => ({ mutate: h.imp, isPending: false }),
}));
import { CrmWorkspace } from '../src/components/crm-workspace';

const qc = new QueryClient();
const view = () => {
  const result = render(
    <QueryClientProvider client={qc}>
      <CrmWorkspace section="leads" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Glyph' }));
  return result;
};
const row = (o: Partial<CrmLeadImportRow>): CrmLeadImportRow => ({
  row: 2,
  firstName: 'Ada',
  lastName: 'Byron',
  email: 'ada@example.invalid',
  stage: null,
  notes: '',
  status: 'ready',
  error: null,
  ...o,
});
const result = (o: Partial<CrmLeadImportResult>): CrmLeadImportResult => ({
  rows: [row({})],
  created: 0,
  duplicates: 0,
  invalid: 0,
  ready: 1,
  committed: false,
  ...o,
});
const csvFile = (text: string, name = 'leads.csv') =>
  new File([text], name, { type: 'text/csv' });
const pick = async (file: File) => {
  fireEvent.change(screen.getByTestId('input-import-file'), {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(
      (screen.getByTestId('button-import-preview') as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
};
const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
const lastCb = (m: typeof h.imp) => m.mock.calls.at(-1)![1] as Cb;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { createError: false, createPending: false });
});
afterEach(cleanup);

it('shows both lead actions in the empty state with no writes', () => {
  view();
  expect(screen.getByTestId('state-empty')).toBeTruthy();
  fireEvent.click(btn('button-lead-import'));
  expect(
    screen.getByTestId('link-import-template').getAttribute('href'),
  ).toMatch(/glyph-leads-template\.csv$/);
  expect(h.imp).not.toHaveBeenCalled();
});

it('validates and creates a single lead with the exact payload', () => {
  const spy = vi.spyOn(qc, 'invalidateQueries');
  view();
  fireEvent.click(btn('button-lead-add'));
  fireEvent.click(btn('button-lead-save'));
  expect(screen.getByTestId('text-lead-invalid').textContent).toMatch(
    /required/,
  );
  expect(h.create).not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId('input-lead-email'), {
    target: { value: ' ada@analytic.test ' },
  });
  fireEvent.change(screen.getByTestId('input-lead-first'), {
    target: { value: 'Ada' },
  });
  const stage = screen.getByTestId('select-lead-stage') as HTMLSelectElement;
  expect([...stage.options].some((o) => /Opportunity/.test(o.value))).toBe(
    false,
  );
  fireEvent.change(stage, { target: { value: 'Sales Lead' } });
  fireEvent.click(btn('button-lead-save'));
  expect(h.create.mock.calls[0][0]).toEqual({
    data: {
      firstName: 'Ada',
      lastName: '',
      email: 'ada@analytic.test',
      stage: 'Sales Lead',
      notes: '',
    },
  });
  act(() => lastCb(h.create).onSuccess!({ contactId: 'c9' }));
  for (const k of [
    '/api/glyph/crm',
    '/api/glyph/contacts',
    '/api/glyph/companies',
  ])
    expect(spy).toHaveBeenCalledWith({ queryKey: [k] });
  expect(screen.queryByTestId('form-lead-add')).toBeNull();
});

it('keeps inputs on a duplicate error and disables while pending', () => {
  h.createError = true;
  const { rerender } = view();
  fireEvent.click(btn('button-lead-add'));
  fireEvent.change(screen.getByTestId('input-lead-email'), {
    target: { value: 'dup@x.test' },
  });
  expect(screen.getByTestId('text-lead-error').textContent).toMatch(/kept/);
  h.createPending = true;
  rerender(
    <QueryClientProvider client={qc}>
      <CrmWorkspace section="leads" />
    </QueryClientProvider>,
  );
  expect(btn('button-lead-save').disabled).toBe(true);
  expect(btn('button-lead-cancel').disabled).toBe(true);
  expect(btn('button-lead-import').disabled).toBe(true);
  expect(btn('button-lead-add').disabled).toBe(true);
  expect(
    (screen.getByTestId('input-lead-email') as HTMLInputElement).value,
  ).toBe('dup@x.test');
});

it('previews then commits the same csv and blocks repeats', async () => {
  const spy = vi.spyOn(qc, 'invalidateQueries');
  view();
  fireEvent.click(btn('button-lead-import'));
  await pick(csvFile('email\nada@example.invalid\n'));
  expect(h.imp).not.toHaveBeenCalled();
  fireEvent.click(btn('button-import-preview'));
  expect(h.imp.mock.calls[0][0]).toEqual({
    data: { csv: 'email\nada@example.invalid\n', commit: false },
  });
  expect(btn('button-lead-add').disabled).toBe(true);
  expect(btn('button-import-close').disabled).toBe(true);
  act(() =>
    lastCb(h.imp).onSuccess!(
      result({ rows: [row({ notes: 'Met at\nthe meetup' })] }),
    ),
  );
  expect(btn('button-lead-add').disabled).toBe(false);
  expect(screen.getByTestId('text-import-notes-2').textContent).toBe(
    'Met at\nthe meetup',
  );
  expect(screen.getByTestId('row-import-2')).toBeTruthy();
  fireEvent.click(btn('button-import-commit'));
  expect(h.imp.mock.calls[1][0]).toEqual({
    data: { csv: 'email\nada@example.invalid\n', commit: true },
  });
  act(() =>
    lastCb(h.imp).onSuccess!(
      result({
        committed: true,
        created: 1,
        ready: 0,
        rows: [row({ status: 'created' })],
      }),
    ),
  );
  expect(screen.getByTestId('text-import-summary').textContent).toMatch(
    /Imported 1 new lead\. Skipped 0/,
  );
  expect(screen.queryByTestId('button-import-commit')).toBeNull();
  expect(spy).toHaveBeenCalledWith({ queryKey: ['/api/glyph/contacts'] });
  expect(btn('input-import-file').disabled).toBe(false);
});

it('blocks commit with invalid rows and shows duplicates', async () => {
  view();
  fireEvent.click(btn('button-lead-import'));
  await pick(csvFile('email\nbad\n'));
  fireEvent.click(btn('button-import-preview'));
  const rows = [
    row({ status: 'invalid', error: 'Email is not valid.' }),
    row({ row: 3, status: 'duplicate', error: 'Already a contact.' }),
  ];
  act(() =>
    lastCb(h.imp).onSuccess!(
      result({ rows, invalid: 1, duplicates: 1, ready: 0 }),
    ),
  );
  expect(btn('button-import-commit').disabled).toBe(true);
  expect(screen.getByTestId('row-import-2').textContent).toMatch(/not valid/);
  expect(screen.getByTestId('row-import-3').textContent).toMatch(/duplicate/i);
  expect(screen.getByTestId('table-import-rows').className).toMatch(/max-h-72/);
  expect(screen.getByTestId('table-import-rows').className).toMatch(
    /max-w-full/,
  );
  expect(screen.getByTestId('panel-lead-import').className).toMatch(/min-w-0/);
  expect(screen.getByRole('columnheader', { name: 'Notes' })).toBeTruthy();
  expect(screen.getByRole('columnheader', { name: 'Status' })).toBeTruthy();
});

it('invalidates a stale preview when the file changes', async () => {
  view();
  fireEvent.click(btn('button-lead-import'));
  await pick(csvFile('email\na@x.test\n'));
  fireEvent.click(btn('button-import-preview'));
  const stale = lastCb(h.imp);
  await pick(csvFile('email\nb@x.test\n', 'b.csv'));
  act(() => stale.onSuccess!(result({})));
  expect(screen.queryByTestId('button-import-commit')).toBeNull();
  act(() => stale.onError!(new Error('x')));
  expect(screen.queryByTestId('text-import-error')).toBeNull();
  fireEvent.click(btn('button-import-preview'));
  expect(h.imp.mock.calls[1][0].data.csv).toBe('email\nb@x.test\n');
});

it('rejects oversized files and shows server errors without retrying', async () => {
  view();
  fireEvent.click(btn('button-lead-import'));
  fireEvent.change(screen.getByTestId('input-import-file'), {
    target: { files: [csvFile('x'.repeat(200_001))] },
  });
  expect(screen.getByTestId('text-import-error').textContent).toMatch(
    /200,000/,
  );
  expect(btn('button-import-preview').disabled).toBe(true);
  await pick(csvFile('email,foo\na@x.test,1\n'));
  fireEvent.click(btn('button-import-preview'));
  act(() => lastCb(h.imp).onError!(new Error('Unknown column foo')));
  expect(screen.getByTestId('text-import-error').textContent).toBe(
    'Server said no.',
  );
  expect(h.imp).toHaveBeenCalledTimes(1);
});
