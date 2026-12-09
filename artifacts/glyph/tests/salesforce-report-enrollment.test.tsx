import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SalesforceReportEnrollment } from '@/components/salesforce-report-enrollment';

const FP = 'a'.repeat(64);
const h = vi.hoisted(() => ({
  admin: true,
  accessPending: false,
  published: true,
  fingerprint: '',
  complete: true,
  recipientsFetching: false,
  servedOffset: 0,
  nextOffset: null as number | null,
  returnedRecipients: 3,
  rows: null as typeof ROWS | null,
  mutate: vi.fn(),
  reset: vi.fn(),
  invalidate: vi.fn(),
  fetchReportPage: vi.fn(),
  reportsQuery: vi.fn(),
  recipientsQuery: vi.fn(),
}));
const ROWS = [
  {
    id: '00QAAAAAAAAAAAA',
    objectName: 'Lead',
    firstName: 'Mara',
    lastName: 'Osei',
    email: 'mara@kiln.io',
    company: 'Kiln',
    disabledReason: null,
  },
  {
    id: '003AAAAAAAAAAAA',
    objectName: 'Contact',
    firstName: 'Ivo',
    lastName: 'Brandt',
    email: 'ivo@ferro.de',
    company: 'Ferro',
    disabledReason: null,
  },
  {
    id: '00QBBBBBBBBBBBB',
    objectName: 'Lead',
    firstName: 'Tal',
    lastName: 'Ruiz',
    email: 'tal@x.io',
    company: 'X',
    disabledReason: 'Opted out',
  },
];
function recipientResult(params: { reportId: string; organizationId: string }) {
  return {
    data: params.reportId
      ? {
          organizationId: params.organizationId,
          reportId: params.reportId,
          offset: h.servedOffset,
          name: 'Q3 pipeline',
          fingerprint: h.fingerprint,
          complete: h.complete,
          returnedRecipients: h.returnedRecipients,
          nextOffset: h.nextOffset,
          recipients: h.rows ?? ROWS,
        }
      : undefined,
    isPending: false,
    isFetching: h.recipientsFetching,
    isError: false,
    refetch: vi.fn(),
  };
}
vi.mock('@clerk/react', () => ({ useUser: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/tracking-origin', async (orig) => ({
  ...(await orig<object>()),
  isPreview: () => !h.published,
  validTrackingOrigin: () => h.published,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
}));
vi.mock('@workspace/api-client-react', async (orig) => ({
  ...(await orig<object>()),
  getSalesforceReportRecipients: (params: unknown) => h.fetchReportPage(params),
  useGetSystemAccess: () => ({
    data: h.accessPending ? undefined : { isSystemAdmin: h.admin },
    isPending: h.accessPending,
    isError: false,
    refetch: vi.fn(),
  }),
  useListSalesforceReports: (params: unknown, options: unknown) => {
    h.reportsQuery(params, options);
    return {
      data: {
        organizationId: '00DAAAAAAAAAAAA',
        reports: [
          { id: '00OAAAAAAAAAAAA', name: 'Q3 pipeline', folder: 'Sales' },
        ],
        nextAfter: null,
      },
      isPending: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  useGetSalesforceReportRecipients: (
    params: { reportId: string; organizationId: string; offset: number },
    options: unknown,
  ) => {
    h.recipientsQuery(params, options);
    return recipientResult(params);
  },
  useEnrollSalesforceReport: () => ({
    mutate: h.mutate,
    reset: h.reset,
    isPending: false,
    isError: false,
  }),
}));

beforeEach(() => {
  Object.assign(h, {
    admin: true,
    accessPending: false,
    published: true,
    fingerprint: FP,
    complete: true,
    recipientsFetching: false,
    servedOffset: 0,
    nextOffset: null,
    returnedRecipients: 3,
    rows: null,
  });
  vi.clearAllMocks();
  h.fetchReportPage.mockReset();
});
afterEach(cleanup);

function openReport() {
  render(<SalesforceReportEnrollment sequenceId="seq-1" />);
  fireEvent.click(screen.getByTestId('button-report-00OAAAAAAAAAAAA'));
}

function makeEligibleRows(count: number) {
  return Array.from({ length: count }, (_unused, index) => ({
    ...ROWS[0],
    id: `00Q${String(index).padStart(12, '0')}`,
    email: `recipient-${index}@example.invalid`,
    disabledReason: null,
  }));
}

function mockReportPage(rows: ReturnType<typeof makeEligibleRows>) {
  return async ({
    reportId,
    organizationId,
    offset,
    limit,
  }: {
    reportId: string;
    organizationId: string;
    offset: number;
    limit: number;
  }) => ({
    reportId,
    organizationId,
    offset,
    name: 'Q3 pipeline',
    fingerprint: FP,
    complete: true,
    returnedRecipients: rows.length,
    nextOffset: offset + limit < rows.length ? offset + limit : null,
    recipients: rows.slice(offset, offset + limit),
  });
}

it('selects and enrolls up to 2,000 eligible people across report pages', async () => {
  const allRows = Array.from({ length: 2200 }, (_unused, index) => ({
    ...ROWS[0],
    id: `00Q${String(index).padStart(12, '0')}`,
    email: `recipient-${index}@example.invalid`,
    disabledReason: index % 100 === 0 ? 'Opted out' : null,
  }));
  h.fetchReportPage.mockImplementation(
    async ({
      reportId,
      organizationId,
      offset,
      limit,
    }: {
      reportId: string;
      organizationId: string;
      offset: number;
      limit: number;
    }) => ({
      reportId,
      organizationId,
      offset,
      name: 'Q3 pipeline',
      fingerprint: FP,
      complete: true,
      returnedRecipients: allRows.length,
      nextOffset: offset + limit < allRows.length ? offset + limit : null,
      recipients: allRows.slice(offset, offset + limit),
    }),
  );
  openReport();
  fireEvent.click(screen.getByTestId('button-select-all-report-recipients'));
  await waitFor(() =>
    expect(
      screen.getByTestId('text-report-selected-count').textContent,
    ).toContain('2,000/2,000'),
  );
  expect(h.fetchReportPage).toHaveBeenCalledTimes(2);
  expect(
    h.fetchReportPage.mock.calls.every(([params]) => params.limit === 2000),
  ).toBe(true);
  fireEvent.click(screen.getByTestId('checkbox-report-permission'));
  fireEvent.click(screen.getByTestId('button-report-enroll'));
  expect(h.mutate.mock.calls[0][0].data.recipientIds).toHaveLength(2000);
}, 15_000);

it('distinguishes current-page selection from selecting all 446 report rows', async () => {
  const allRows = makeEligibleRows(446);
  h.returnedRecipients = allRows.length;
  h.nextOffset = 200;
  h.rows = allRows.slice(0, 200);
  h.fetchReportPage.mockImplementation(mockReportPage(allRows));
  openReport();
  expect(
    screen.getByRole('button', {
      name: 'Select eligible across all 446 report rows',
    }),
  ).toBeTruthy();

  fireEvent.click(screen.getByTestId('button-select-all-recipient-page'));
  expect(
    screen.getByTestId('text-report-selected-count').textContent,
  ).toContain('200/2,000');

  fireEvent.click(screen.getByTestId('button-select-all-report-recipients'));
  await waitFor(() =>
    expect(
      screen.getByTestId('text-report-selected-count').textContent,
    ).toContain('446/2,000'),
  );
  expect(h.fetchReportPage).toHaveBeenCalledWith(
    expect.objectContaining({ offset: 0, limit: 2000 }),
  );
}, 15_000);

it('does not fetch Salesforce until admin access is known', () => {
  h.accessPending = true;
  const { rerender } = render(
    <SalesforceReportEnrollment sequenceId="seq-1" />,
  );
  expect(h.reportsQuery.mock.calls.at(-1)?.[1].query.enabled).toBe(false);
  h.accessPending = false;
  h.admin = false;
  rerender(<SalesforceReportEnrollment sequenceId="seq-1" />);
  expect(screen.getByTestId('report-admin-gate').textContent).toContain(
    'administrator',
  );
  expect(h.reportsQuery.mock.calls.at(-1)?.[1].query.enabled).toBe(false);
  expect(h.reportsQuery.mock.calls.at(-1)?.[1].query.queryKey).toContain('u1');
});
it('bulk selects eligible report rows but still requires permission before enrollment', () => {
  openReport();
  fireEvent.click(screen.getByTestId('button-select-all-recipient-page'));
  expect(
    (screen.getByLabelText('Select tal@x.io') as HTMLInputElement).checked,
  ).toBe(false);
  expect(h.mutate).not.toHaveBeenCalled();
  expect(
    (screen.getByTestId('button-report-enroll') as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('checkbox-report-permission'));
  fireEvent.click(screen.getByTestId('button-report-enroll'));
  expect(h.mutate.mock.lastCall?.[0].data.recipientIds).toHaveLength(2);
});
it('clears report bulk selections and their permission confirmation', () => {
  openReport();
  fireEvent.click(screen.getByTestId('button-select-all-recipient-page'));
  fireEvent.click(screen.getByTestId('checkbox-report-permission'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Clear report selection' }),
  );
  expect(
    screen.getByText('0/2,000 people selected for enrollment'),
  ).toBeTruthy();
  expect(
    (screen.getByTestId('checkbox-report-permission') as HTMLInputElement)
      .checked,
  ).toBe(false);
});

it('blocks enrollment in Preview and links to published sequences', () => {
  h.published = false;
  openReport();
  fireEvent.click(screen.getByLabelText('Select mara@kiln.io'));
  fireEvent.click(screen.getByTestId('checkbox-report-permission'));
  expect(
    (screen.getByTestId('button-report-enroll') as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(
    screen.getByTestId('link-published-sequences').getAttribute('href'),
  ).toBe('https://glyph.rocks/sequences');
  fireEvent.submit(screen.getByTestId('button-report-enroll').closest('form')!);
  expect(h.mutate).not.toHaveBeenCalled();
});

it('blocks ineligible rows and sends the exact contract, then invalidates caches', () => {
  h.complete = false;
  openReport();
  expect(screen.getByTestId('text-report-partial')).toBeTruthy();
  expect(
    (screen.getByLabelText('Select tal@x.io') as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByLabelText('Select mara@kiln.io'));
  fireEvent.click(screen.getByLabelText('Select ivo@ferro.de'));
  expect(
    (screen.getByTestId('button-report-enroll') as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByTestId(
        'button-select-all-report-recipients',
      ) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('checkbox-report-permission'));
  fireEvent.click(screen.getByTestId('button-report-enroll'));
  expect(h.mutate).toHaveBeenCalledTimes(1);
  const [vars, opts] = h.mutate.mock.calls[0];
  expect(vars).toEqual({
    reportId: '00OAAAAAAAAAAAA',
    data: {
      sequenceId: 'seq-1',
      organizationId: '00DAAAAAAAAAAAA',
      recipientIds: ['00QAAAAAAAAAAAA', '003AAAAAAAAAAAA'],
      fingerprint: FP,
      permissionConfirmed: true,
    },
  });
  opts.onSuccess({ imported: 1, enrolled: 2, skipped: 0 });
  const keys = h.invalidate.mock.calls.map((c) =>
    JSON.stringify(c[0].queryKey),
  );
  expect(keys.some((k) => k.includes('seq-1') && k.includes('analytics'))).toBe(
    true,
  );
  expect(keys.some((k) => k.includes('contacts'))).toBe(true);
  expect(keys.length).toBe(3);
});

it('retains consent across pages but clears it when report membership changes', () => {
  h.nextOffset = 200;
  h.returnedRecipients = 400;
  const { rerender } = render(
    <SalesforceReportEnrollment sequenceId="seq-1" />,
  );
  fireEvent.click(screen.getByTestId('button-report-00OAAAAAAAAAAAA'));
  fireEvent.click(screen.getByLabelText('Select mara@kiln.io'));
  fireEvent.click(screen.getByTestId('checkbox-report-permission'));
  expect(
    (screen.getByTestId('button-report-enroll') as HTMLButtonElement).disabled,
  ).toBe(false);
  h.servedOffset = 200;
  fireEvent.click(screen.getByTestId('button-recipients-next'));
  expect(
    screen.getByTestId('text-report-selected-count').textContent,
  ).toContain('1/2,000');
  expect(
    (screen.getByTestId('checkbox-report-permission') as HTMLInputElement)
      .checked,
  ).toBe(true);
  h.servedOffset = 0;
  fireEvent.click(screen.getByTestId('button-recipients-previous'));
  h.recipientsFetching = true;
  rerender(<SalesforceReportEnrollment sequenceId="seq-1" />);
  expect(
    (screen.getByTestId('button-report-enroll') as HTMLButtonElement).disabled,
  ).toBe(true);
  h.recipientsFetching = false;
  h.fingerprint = 'b'.repeat(64);
  rerender(<SalesforceReportEnrollment sequenceId="seq-1" />);
  expect(
    screen.getByTestId('text-report-selected-count').textContent,
  ).toContain('0/2,000');
  expect(
    (screen.getByTestId('checkbox-report-permission') as HTMLInputElement)
      .checked,
  ).toBe(false);
  expect(
    (screen.getByLabelText('Select mara@kiln.io') as HTMLInputElement).checked,
  ).toBe(false);
});

it('blocks selection and enrollment when the served offset differs from the request', () => {
  h.servedOffset = 25;
  openReport();
  expect(screen.queryByLabelText('Select mara@kiln.io')).toBeNull();
  expect(screen.getByTestId('status-report-rows-loading')).toBeTruthy();
  expect(
    (screen.getByTestId('button-report-enroll') as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(
    (screen.getByTestId('checkbox-report-permission') as HTMLInputElement)
      .disabled,
  ).toBe(true);
  fireEvent.submit(screen.getByTestId('button-report-enroll').closest('form')!);
  expect(h.mutate).not.toHaveBeenCalled();
});
