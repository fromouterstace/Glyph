import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { Router } from 'wouter';
import { afterEach, expect, it, vi } from 'vitest';
import type { SalesforceLead } from '@workspace/api-client-react';
import { SequenceCreationWizard } from '@/components/sequence-creation-wizard';

const h = vi.hoisted(() => ({
  prepare: vi.fn(),
  enroll: vi.fn(),
  stage: vi.fn(),
  published: true,
  reportSearches: vi.fn(),
  reportRefresh: vi.fn(),
  recipientReads: vi.fn(),
  fingerprint: 'report-version-1',
  reportComplete: true,
  organizationId: '00Diw000005QdyvEAC',
  reportNextOffset: null as number | null,
}));
vi.mock('@/lib/tracking-origin', async (original) => ({
  ...(await original<object>()),
  validTrackingOrigin: () => h.published,
}));

const org = '00Diw000005QdyvEAC';
const firstLead: SalesforceLead = {
  id: '00Q000000000001AAA',
  firstName: 'Avery',
  lastName: 'Ng',
  email: 'avery@example.com',
  company: 'Northwind',
  disabledReason: null,
};
const secondLead: SalesforceLead = {
  id: '00Q000000000002AAA',
  firstName: 'Sam',
  lastName: 'Rivera',
  email: 'sam@example.com',
  company: 'Contoso',
  disabledReason: null,
};

vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: 'user-1' } }),
}));
vi.mock('@workspace/api-client-react', () => ({
  getListSalesforceReportsQueryKey: (params: unknown) => [
    '/salesforce/reports',
    params,
  ],
  getGetSalesforceReportRecipientsQueryKey: (params: unknown) => [
    '/salesforce/reports/recipients',
    params,
  ],
  useListSalesforceReports: mockReports,
  useGetSalesforceReportRecipients: mockRecipients,
  getGetSystemAccessQueryKey: () => ['/system/access'],
  getListSalesforceLeadsQueryKey: (params: { after?: string }) => [
    '/salesforce/leads',
    params.after ?? 'first',
  ],
  useGetSystemAccess: () => ({
    data: { isSystemAdmin: true },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useListSalesforceLeads: (params: { after?: string; source?: string }) => ({
    data: {
      organizationId: h.organizationId,
      source: params.source,
      lastCompleteSyncAt: '2026-12-06T19:28:33.140Z',
      quotaRetryAt: '2026-12-06T20:23:01.166Z',
      leads: params.after ? [secondLead] : [firstLead],
      nextAfter: params.after ? null : 'next-page',
    },
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

function mockReports(
  params: unknown,
  options: { query: { enabled: boolean } },
) {
  h.reportSearches(params, options.query.enabled);
  return {
    refetch: h.reportRefresh,
    data: options.query.enabled
      ? {
          organizationId: h.organizationId,
          reports: [
            {
              id: '00O000000000001AAA',
              name: 'Beauty prospects',
              folder: 'Sales',
            },
          ],
          nextAfter: null,
        }
      : undefined,
    isFetching: false,
    isPending: !options.query.enabled,
    isError: false,
  };
}

function mockRecipients(
  params: { reportId: string; offset: number },
  options: { query: { enabled: boolean } },
) {
  h.recipientReads(params, options.query.enabled);
  return {
    data: options.query.enabled
      ? {
          ...params,
          organizationId: h.organizationId,
          fingerprint: h.fingerprint,
          complete: h.reportComplete,
          recipients: [
            { ...firstLead, objectName: 'Lead' },
            { ...secondLead, objectName: 'Lead' },
            {
              ...secondLead,
              id: '003000000000001AAA',
              objectName: 'Contact',
            },
            {
              ...secondLead,
              id: '00Q000000000003AAA',
              objectName: 'Lead',
              disabledReason: 'Opted out',
            },
          ],
          nextOffset: h.reportNextOffset,
        }
      : undefined,
    isPending: !options.query.enabled,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  };
}
vi.mock('@/components/sequence-steps-editor', () => ({
  SequenceStepsEditor: ({
    onChange,
  }: {
    onChange: (steps: unknown[]) => void;
  }) => (
    <button
      type="button"
      data-testid="test-fill-group-copy"
      onClick={() =>
        onChange([
          { subject: 'Hello', body: 'A personal message', delayHours: '0' },
        ])
      }
    >
      Fill group copy
    </button>
  ),
}));
vi.mock('@/components/salesforce-copy-preview', () => ({
  SalesforceCopyPreview: ({
    onPreviewChange,
  }: {
    onPreviewChange: (ready: boolean) => void;
  }) => (
    <button
      type="button"
      data-testid="test-preview-copy"
      onClick={() => onPreviewChange(true)}
    >
      Preview sample
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  h.published = true;
  h.fingerprint = 'report-version-1';
  h.reportComplete = true;
  h.organizationId = org;
  h.reportNextOffset = null;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  return render(
    <Router>
      <SequenceCreationWizard
        onCancel={vi.fn()}
        onPrepareGroup={h.prepare}
        onEnrollGroup={h.enroll}
        onStageIndividual={h.stage}
      />
    </Router>,
  );
}

function chooseLead() {
  fireEvent.click(
    screen.getByTestId(`checkbox-salesforce-lead-${firstLead.id}`),
  );
}

it('keeps the selected Salesforce Lead while paging through results', () => {
  setup();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Northwind launch' },
  });
  chooseLead();
  expect(
    screen.getByTestId('text-selected-across-pages').textContent,
  ).toContain('1 selected');
  fireEvent.click(screen.getByTestId('button-salesforce-next-page'));
  expect(
    screen.getByTestId('text-selected-across-pages').textContent,
  ).toContain('1 selected');
  fireEvent.click(screen.getByTestId('button-salesforce-first-page'));
  expect(
    (
      screen.getByTestId(
        `checkbox-salesforce-lead-${firstLead.id}`,
      ) as HTMLInputElement
    ).checked,
  ).toBe(true);
});

it('uses saved Leads and labels their freshness and quota cooldown', () => {
  setup();
  const notice = screen.getByTestId('status-salesforce-mirror').textContent;
  expect(notice).toContain('paging use no Salesforce API calls');
  expect(notice).toContain('Last complete sync');
  expect(notice).toContain('next eligible retry');
  expect(notice).toContain('fresh Salesforce validation');
});

it('explains a missing sequence name next to Continue and enables it after naming', () => {
  setup();
  chooseLead();
  const button = screen.getByTestId(
    'button-continue-to-copy',
  ) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(screen.getByTestId('status-audience-readiness').textContent).toContain(
    'Enter a sequence name',
  );
  expect(
    screen.getByTestId('status-audience-readiness').textContent,
  ).not.toContain('Select at least');
  expect(button.getAttribute('aria-describedby')).toBe(
    'sequence-audience-readiness',
  );
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Beauty launch' },
  });
  expect(button.disabled).toBe(false);
  expect(screen.queryByTestId('status-audience-readiness')).toBeNull();
  fireEvent.click(button);
  expect(screen.getByTestId('button-submit-sequence-creation')).toBeTruthy();
});

it('accepts the pinned 15-character Salesforce organization without inventing verification', () => {
  h.organizationId = '00Diw000005Qdyv';
  setup();
  chooseLead();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Pinned organization' },
  });
  expect(
    (screen.getByTestId('button-continue-to-copy') as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

it('blocks a different Salesforce organization even when a sequence is named', () => {
  h.organizationId = '00D000000000001AAA';
  setup();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Wrong organization' },
  });
  expect(
    (
      screen.getByTestId(
        `checkbox-salesforce-lead-${firstLead.id}`,
      ) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(screen.getByTestId('status-audience-readiness').textContent).toContain(
    'does not match the pinned organization 00Diw000005QdyvEAC',
  );
  expect(
    (screen.getByTestId('button-continue-to-copy') as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(h.enroll).not.toHaveBeenCalled();
});

it('does not pretend a report is complete when the response has another recipient page', () => {
  h.reportNextOffset = 2000;
  setup();
  chooseReport();
  expect(
    (
      screen.getByTestId(
        `checkbox-salesforce-lead-${firstLead.id}`,
      ) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(screen.getByTestId('status-wizard-report').textContent).toContain(
    'more than this view can load',
  );
  expect(screen.queryByTestId('button-salesforce-next-page')).toBeNull();
});

function chooseReport() {
  fireEvent.change(screen.getByTestId('select-audience-source'), {
    target: { value: 'report' },
  });
  fireEvent.change(screen.getByTestId('input-wizard-report-search'), {
    target: { value: 'Beauty' },
  });
  fireEvent.click(screen.getByTestId('button-wizard-report-search'));
  fireEvent.click(
    screen.getByTestId('button-wizard-report-00O000000000001AAA'),
  );
}

it('loads report recipients together on demand and selects only eligible Leads', () => {
  setup();
  expect(h.reportSearches.mock.calls.every((call) => call[1] === false)).toBe(
    true,
  );
  chooseLead();
  chooseReport();
  expect(h.reportSearches).toHaveBeenCalledWith({ search: 'Beauty' }, true);
  expect(
    screen.getByTestId('text-selected-across-pages').textContent,
  ).toContain('0 selected');
  expect(
    (
      screen.getByTestId(
        'checkbox-salesforce-lead-003000000000001AAA',
      ) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByTestId(
        'checkbox-salesforce-lead-00Q000000000003AAA',
      ) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  chooseLead();
  expect(
    screen.getByTestId(`checkbox-salesforce-lead-${secondLead.id}`),
  ).toBeTruthy();
  expect(screen.queryByTestId('button-salesforce-next-page')).toBeNull();
  expect(h.recipientReads).toHaveBeenCalledWith(
    expect.objectContaining({
      offset: 0,
      limit: 2000,
      reportId: '00O000000000001AAA',
    }),
    true,
  );
  expect(
    screen.getByTestId('text-selected-across-pages').textContent,
  ).toContain('1 selected');
  fireEvent.change(screen.getByTestId('select-audience-source'), {
    target: { value: 'mirror' },
  });
  expect(
    screen.getByTestId('text-selected-across-pages').textContent,
  ).toContain('0 selected');
  expect(h.enroll).not.toHaveBeenCalled();
});

it('clears report selections on changed membership and blocks partial report results', () => {
  const view = setup();
  chooseReport();
  chooseLead();
  h.fingerprint = 'report-version-2';
  view.rerender(
    <Router>
      <SequenceCreationWizard
        onCancel={vi.fn()}
        onPrepareGroup={h.prepare}
        onEnrollGroup={h.enroll}
        onStageIndividual={h.stage}
      />
    </Router>,
  );
  expect(
    screen.getByTestId('text-selected-across-pages').textContent,
  ).toContain('0 selected');
  h.reportComplete = false;
  view.rerender(
    <Router>
      <SequenceCreationWizard
        onCancel={vi.fn()}
        onPrepareGroup={h.prepare}
        onEnrollGroup={h.enroll}
        onStageIndividual={h.stage}
      />
    </Router>,
  );
  expect(
    (
      screen.getByTestId(
        `checkbox-salesforce-lead-${firstLead.id}`,
      ) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(screen.getByTestId('status-wizard-report').textContent).toContain(
    'partial results',
  );
});

it('keeps group sequences paused until a personalized preview and final consent', async () => {
  h.prepare.mockResolvedValue('sequence-1');
  h.enroll.mockResolvedValue(undefined);
  setup();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Northwind launch' },
  });
  chooseReport();
  chooseLead();
  fireEvent.click(screen.getByTestId('button-continue-to-copy'));
  fireEvent.click(screen.getByTestId('test-fill-group-copy'));
  fireEvent.click(screen.getByTestId('button-submit-sequence-creation'));

  await waitFor(() => expect(h.prepare).toHaveBeenCalledOnce());
  expect(h.prepare).toHaveBeenCalledWith({
    name: 'Northwind launch',
    steps: [{ subject: 'Hello', body: 'A personal message', delayHours: 0 }],
  });
  expect(h.enroll).not.toHaveBeenCalled();
  expect(
    (screen.getByTestId('button-activate-and-enroll') as HTMLButtonElement)
      .disabled,
  ).toBe(true);

  fireEvent.click(screen.getByTestId('checkbox-group-permission'));
  expect(
    (screen.getByTestId('button-activate-and-enroll') as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByTestId('test-preview-copy'));
  fireEvent.click(screen.getByTestId('button-activate-and-enroll'));

  await waitFor(() => expect(h.enroll).toHaveBeenCalledOnce());
  expect(h.enroll).toHaveBeenCalledWith({
    sequenceId: 'sequence-1',
    organizationId: org,
    leadIds: [firstLead.id],
  });
  expect(screen.getByTestId('status-sequence-created').textContent).toContain(
    'reviewed shared sequence is active',
  );
});

it('allows a deliberate repeat search instead of leaving an earlier report result stuck', () => {
  setup();
  chooseReport();
  fireEvent.click(screen.getByTestId('button-wizard-report-search'));
  expect(h.reportRefresh).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('status-wizard-report')).toBeNull();
  expect(h.enroll).not.toHaveBeenCalled();
  expect(h.stage).not.toHaveBeenCalled();
});

it('stages individual drafts only when the CSV matches the selected Leads', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const csv = [
    'SalesforceLeadId,Company,Email1_Subject,Email1_Body,Email2_Subject,Email2_Body,Email3_Breakup_Subject,Email3_Breakup_Body',
    `${firstLead.id},Northwind,Hello,A personal email,Follow up,One follow up,Closing,Final note`,
  ].join('\n');
  h.stage.mockResolvedValue(undefined);
  setup();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Northwind tailored outreach' },
  });
  fireEvent.click(screen.getByTestId('radio-sequence-individual'));
  chooseReport();
  chooseLead();
  fireEvent.click(screen.getByTestId('button-continue-to-copy'));
  fireEvent.change(screen.getByTestId('input-individual-drafts-csv'), {
    target: {
      files: [{ name: 'northwind.csv', text: async () => csv }],
    },
  });
  await screen.findByTestId('status-csv-lead-match');
  expect(screen.getByTestId('status-csv-lead-match').textContent).toContain(
    '1 CSV rows match',
  );
  fireEvent.click(screen.getByTestId('button-submit-sequence-creation'));

  await waitFor(() => expect(h.stage).toHaveBeenCalledOnce());
  const staged = h.stage.mock.calls[0][0];
  expect(staged.name).toBe('Northwind tailored outreach');
  expect(staged.organizationId).toBe(org);
  expect(staged.leadIds).toEqual([firstLead.id]);
  expect(staged.file.drafts).toHaveLength(1);
  expect(staged.file.drafts[0].steps[0].body).toBe('A personal email');
  expect(staged.file).not.toHaveProperty('raw');
  expect(h.enroll).not.toHaveBeenCalled();
  expect(screen.getByTestId('status-sequence-created').textContent).toContain(
    'Reviewer approval is still required',
  );
});

it('blocks activation in Preview even after previewing copy and confirming permission', async () => {
  h.published = false;
  h.prepare.mockResolvedValue('preview-sequence');
  setup();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Preview only' },
  });
  chooseLead();
  fireEvent.click(screen.getByTestId('button-continue-to-copy'));
  fireEvent.click(screen.getByTestId('test-fill-group-copy'));
  fireEvent.click(screen.getByTestId('button-submit-sequence-creation'));
  await screen.findByTestId('status-preview-activation-blocked');
  fireEvent.click(screen.getByTestId('test-preview-copy'));
  fireEvent.click(screen.getByTestId('checkbox-group-permission'));
  const enroll = screen.getByTestId(
    'button-activate-and-enroll',
  ) as HTMLButtonElement;
  expect(enroll.disabled).toBe(true);
  fireEvent.click(enroll);
  expect(h.enroll).not.toHaveBeenCalled();
});

it('rejects oversized files before reading and mismatched CSV Leads before staging', async () => {
  setup();
  fireEvent.change(screen.getByTestId('input-sequence-name'), {
    target: { value: 'Individual cohort' },
  });
  fireEvent.click(screen.getByTestId('radio-sequence-individual'));
  chooseLead();
  fireEvent.click(screen.getByTestId('button-continue-to-copy'));
  const text = vi.fn();
  fireEvent.change(screen.getByTestId('input-individual-drafts-csv'), {
    target: { files: [{ name: 'large.csv', size: 8 * 1024 * 1024 + 1, text }] },
  });
  expect(
    screen.getByTestId('status-individual-csv-error').textContent,
  ).toContain('8 MB');
  expect(text).not.toHaveBeenCalled();
  const csv = [
    'SalesforceLeadId,Email1_Subject,Email1_Body,Email2_Subject,Email2_Body,Email3_Breakup_Subject,Email3_Breakup_Body',
    `${secondLead.id},Hello,Body,Follow up,Follow-up body,Closing,Closing body`,
  ].join('\n');
  fireEvent.change(screen.getByTestId('input-individual-drafts-csv'), {
    target: { files: [{ name: 'wrong-lead.csv', text: async () => csv }] },
  });
  await screen.findByTestId('status-csv-lead-match');
  expect(screen.getByTestId('status-csv-lead-match').textContent).toContain(
    'match the selection exactly',
  );
  expect(
    (screen.getByTestId('button-submit-sequence-creation') as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(h.stage).not.toHaveBeenCalled();
});
