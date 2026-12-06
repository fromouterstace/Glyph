import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { parseDraftCsv } from '@/lib/individual-draft-csv';
import { IndividualDraftImport } from '@/components/individual-draft-import';
import {
  repairCsv,
  repairFile,
  repairOrg,
  repairResponse,
} from './helpers/csv-repair-fixture';
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: 'import-reviewer' } }),
}));
import {
  parseDraftImport,
  draftImportRequests,
} from '@/lib/individual-draft-import';

const calls = vi.hoisted(() => ({
  save: vi.fn(),
  objects: vi.fn(),
  review: vi.fn(),
}));
vi.mock('@workspace/api-client-react', () => ({
  getListIndividualSequencesQueryKey: () => ['/api/glyph/individual-sequences'],
  importIndividualDrafts: calls.save,
  listSalesforceObjects: calls.objects,
  reviewSalesforceCsvRepair: calls.review,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
function payload(count = 1) {
  return {
    format: 'glyph-individual-drafts-v1',
    externalId: '415b5ac0-c86b-4292-978f-f4dd38721610',
    organizationId: '00D000000000001AAA',
    drafts: Array.from({ length: count }, (_, index) => ({
      leadId: `00Q${String(index).padStart(12, '0')}`,
      researchSummary: 'Public campaign evidence',
      researchSources: ['https://example.invalid/research'],
      steps: [
        { subject: 'Specific subject', body: 'Personal copy', delayDays: 0 },
      ],
    })),
  };
}
function setup() {
  const cache = new QueryClient();
  cache.setQueryData(['/api/glyph/individual-sequences'], { drafts: [] });
  const done = vi.fn();
  render(
    <QueryClientProvider client={cache}>
      <IndividualDraftImport onImported={done} />
    </QueryClientProvider>,
  );
  return { cache, done };
}

it('reviews and applies an exact-match repair without importing or approving drafts', async () => {
  calls.objects.mockResolvedValue({ organizationId: repairOrg });
  calls.review.mockResolvedValue(repairResponse());
  vi.stubGlobal('crypto', webcrypto);
  setup();
  const input = screen.getByLabelText('Leads and outreach CSV');
  fireEvent.change(input, { target: { files: [repairFile(repairCsv())] } });
  await screen.findByTestId('checkbox-csv-fix-lead-2');
  expect(calls.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('checkbox-csv-fix-lead-2'));
  fireEvent.click(screen.getByTestId('checkbox-csv-approve'));
  fireEvent.click(screen.getByTestId('button-csv-apply-fixes'));
  await screen.findByTestId('status-csv-repair-ready');
  expect(screen.getByText(/1 sequences/).textContent).toContain(
    '3 email steps',
  );
  expect(calls.save).not.toHaveBeenCalled();
});
function payloadCsv(value: ReturnType<typeof payload>) {
  const files = value.drafts.map((draft) =>
    csvFile({
      SalesforceLeadId: draft.leadId,
      SalesforceOrganizationId: value.organizationId,
      BatchExternalId: value.externalId,
      Research_Summary: draft.researchSummary,
      Source_URLs: draft.researchSources.join('\n'),
      Email1_Subject: draft.steps[0].subject,
      Email1_Body: draft.steps[0].body,
      Email2_Subject: draft.steps[0].subject,
      Email2_Body: draft.steps[0].body,
      Email3_Breakup_Subject: draft.steps[0].subject,
      Email3_Breakup_Body: draft.steps[0].body,
    }),
  );
  const headerEnd = files[0].indexOf('\r\n') + 2;
  return (
    files[0].slice(0, headerEnd) +
    files.map((file) => file.slice(file.indexOf('\r\n') + 2)).join('')
  );
}
async function choose(value: ReturnType<typeof payload>) {
  fireEvent.change(screen.getByLabelText('Leads and outreach CSV'), {
    target: {
      files: [
        {
          name: 'batch.csv',
          size: 1000,
          text: async () => payloadCsv(value),
        },
      ],
    },
  });
  await screen.findByRole('checkbox');
}
it('validates the entire file and normalizes duplicate lead IDs before any write', () => {
  expect(parseDraftImport(JSON.stringify(payload()))).toEqual(payload());
  const duplicated = payload(2);
  duplicated.drafts[1].leadId = `${duplicated.drafts[0].leadId}AAA`;
  expect(() => parseDraftImport(JSON.stringify(duplicated))).toThrow();
  const bad = payload();
  bad.drafts[0].researchSources = ['javascript:alert(1)'];
  expect(() => parseDraftImport(JSON.stringify(bad))).toThrow();
  expect(() => parseDraftImport(JSON.stringify(payload(201)))).toThrow();
  expect(() => parseDraftImport('{')).toThrow();
});
it('uses stable batch identity, ten-draft chunks and completes only the last chunk', () => {
  const chunks = draftImportRequests(
    parseDraftImport(JSON.stringify(payload(93))),
  );
  expect(chunks).toHaveLength(10);
  expect(
    chunks.slice(0, -1).every((c) => c.drafts.length === 10 && !c.complete),
  ).toBe(true);
  expect(chunks.at(-1)).toMatchObject({
    complete: true,
    externalId: payload().externalId,
  });
  expect(chunks.at(-1)?.drafts).toHaveLength(3);
  expect(chunks.every((c) => c.leadIds.length === 93)).toBe(true);
});
it('bounds Unicode request bytes and rejects a sequence that cannot fit alone', () => {
  const file = parseDraftImport(JSON.stringify(payload(11)));
  file.drafts.forEach((draft) => {
    draft.steps = Array.from({ length: 4 }, () => ({
      subject: 'Personal subject',
      body: '界'.repeat(20000),
      delayDays: 1,
    }));
  });
  const requests = draftImportRequests(file);
  expect(
    requests.every(
      (request) =>
        new TextEncoder().encode(JSON.stringify(request)).length <= 450_000,
    ),
  ).toBe(true);
  file.drafts[0].steps.push(...file.drafts[0].steps);
  expect(() => draftImportRequests(file)).toThrow(/too large/);
});
it('requires confirmation, saves via the real input contract and refreshes the queue', async () => {
  calls.save.mockResolvedValue({ stagedCount: 1, expectedCount: 1 });
  const { cache, done } = setup();
  await choose(payload());
  fireEvent.change(screen.getByTestId('input-individual-batch-name'), {
    target: { value: 'Spring outreach' },
  });
  expect(calls.save).not.toHaveBeenCalled();
  expect(
    (
      screen.getByRole('button', {
        name: 'Import pending drafts',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Import pending drafts' }),
  );
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(calls.save.mock.calls[0][0]).toEqual(
    draftImportRequests(
      await parseDraftCsv(
        payloadCsv(payload()),
        async () => payload().organizationId,
      ),
      'Spring outreach',
    )[0],
  );
  expect(
    cache.getQueryState(['/api/glyph/individual-sequences'])?.isInvalidated,
  ).toBe(true);
  expect(screen.getByRole('status').textContent).toContain(
    'Nothing approved, enrolled, or sent',
  );
});
it('stops on a failed chunk, retains the file and never automatically retries', async () => {
  calls.save.mockRejectedValue(new Error('Eligibility failed'));
  const { done } = setup();
  await choose(payload(11));
  fireEvent.change(screen.getByTestId('input-individual-batch-name'), {
    target: { value: 'Spring outreach' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Import pending drafts' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'same unchanged file',
  );
  expect(calls.save).toHaveBeenCalledOnce();
  expect(done).not.toHaveBeenCalled();
  expect(screen.getByRole('checkbox')).toBeTruthy();
});
function csvFile(extra: Record<string, string> = {}) {
  const row = {
    SalesforceLeadId: '00Q000000000001AAA',
    Company: 'Company, Inc.',
    Email1_Subject: 'Hello, company',
    Email1_Body:
      'Line one,\n"Quoted" second line\n🚀,\nStacy Bradford\nFounding GTM at Frevana',
    Email2_Subject: 'Following up',
    Email2_Body: 'Different follow-up',
    Email3_Breakup_Subject: 'Closing the loop',
    Email3_Breakup_Body: 'Personal breakup',
    ...extra,
  };
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  return `\uFEFF${Object.keys(row).join(',')}\r\n${Object.values(row).map(quote).join(',')}\r\n`;
}
it('reads BOM CSV, quoted commas, newlines and signatures without changing outreach', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const org = vi.fn(async () => payload().organizationId);
  const raw = csvFile({
    Buying_Signals: 'Specific campaign evidence',
    Source_URLs: 'https://example.invalid/evidence',
  });
  const first = await parseDraftCsv(raw, org);
  const again = await parseDraftCsv(
    raw.replace('Different follow-up', 'Edited follow-up'),
    org,
  );
  expect(first.externalId).toBe(again.externalId);
  expect(first.drafts[0].steps[0].body).toBe(
    'Line one,\n"Quoted" second line\n🚀,\nStacy Bradford\nFounding GTM at Frevana',
  );
  expect(first.drafts[0].steps.map((s) => s.delayDays)).toEqual([0, 2, 4]);
  expect(first.drafts[0].researchSummary).toContain(
    'Specific campaign evidence',
  );
  expect(first.drafts[0].researchSources).toEqual([
    'https://example.invalid/evidence',
  ]);
});
it('preserves explicit CSV timing overrides instead of applying the default cadence', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const file = await parseDraftCsv(
    csvFile({
      Email1_DelayDays: '0',
      Email2_DelayDays: '3',
      Email3_DelayDays: '5',
    }),
    async () => payload().organizationId,
  );
  expect(file.drafts[0].steps.map((step) => step.delayDays)).toEqual([0, 3, 5]);
});
it('uses day 1, day 3 and day 7 when optional delay cells are blank', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const file = await parseDraftCsv(
    csvFile({
      Email1_DelayDays: '',
      Email2_DelayDays: ' ',
      Email3_DelayDays: '',
    }),
    async () => payload().organizationId,
  );
  expect(file.drafts[0].steps.map((step) => step.delayDays)).toEqual([0, 2, 4]);
});
it('honors CSV batch metadata so JSON and CSV retries share the same identity', async () => {
  const lookup = vi.fn();
  const file = await parseDraftCsv(
    csvFile({
      BatchExternalId: payload().externalId,
      SalesforceOrganizationId: payload().organizationId,
      Research_Summary: 'Exact saved research',
    }),
    lookup,
  );
  expect(file.externalId).toBe(payload().externalId);
  expect(file.drafts[0].researchSummary).toBe('Exact saved research');
  expect(lookup).not.toHaveBeenCalled();
});
it('rejects missing copy, flagged rows and malformed CSV before importing', async () => {
  const lookup = async () => payload().organizationId;
  for (const raw of [
    'SalesforceLeadId,Email1_Body\n00Q000000000001,Only one email',
    csvFile({ Do_Not_Send_Reason: 'Identity not verified' }),
    csvFile({ Email2_Body: '' }),
    csvFile() + '"unterminated',
  ]) {
    await expect(parseDraftCsv(raw, lookup)).rejects.toThrow();
  }
  expect(calls.save).not.toHaveBeenCalled();
});

it('rejects JSON uploads before reading them or accessing Salesforce', async () => {
  setup();
  const input = screen.getByLabelText(
    'Leads and outreach CSV',
  ) as HTMLInputElement;
  expect(input.accept).toBe('.csv,text/csv');
  const text = vi.fn(async () => JSON.stringify(payload()));
  fireEvent.change(input, {
    target: { files: [{ name: 'batch.json', size: 100, text }] },
  });
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Choose a CSV file',
  );
  expect(text).not.toHaveBeenCalled();
  expect(calls.objects).not.toHaveBeenCalled();
  expect(calls.save).not.toHaveBeenCalled();
});

it('identifies missing Lead IDs as CSV row errors instead of asking for JSON', async () => {
  const lookup = vi.fn();
  await expect(
    parseDraftCsv(csvFile({ SalesforceLeadId: '' }), lookup),
  ).rejects.toThrow('CSV row 2: SalesforceLeadId is missing or invalid');
  expect(lookup).not.toHaveBeenCalled();
  expect(calls.save).not.toHaveBeenCalled();
});

it('names invalid copy and timing columns without requesting JSON', async () => {
  const lookup = vi.fn();
  await expect(
    parseDraftCsv(csvFile({ Email2_Body: '', Email3_DelayDays: '-1' }), lookup),
  ).rejects.toThrow(
    /CSV row 2: Email2_Body is required.*CSV row 2: Email3_DelayDays/,
  );
  expect(lookup).not.toHaveBeenCalled();
});

it('keeps research validation errors CSV-specific', async () => {
  await expect(
    parseDraftCsv(
      csvFile({
        SalesforceOrganizationId: payload().organizationId,
        BatchExternalId: payload().externalId,
        Source_URLs: 'javascript:alert(1)',
      }),
      vi.fn(),
    ),
  ).rejects.toThrow(/^CSV validation failed.*Source_URLs/);
});
it('imports a CSV through the same confirmed draft-only workflow', async () => {
  vi.stubGlobal('crypto', webcrypto);
  calls.objects.mockResolvedValue({ organizationId: payload().organizationId });
  calls.save.mockResolvedValue({ stagedCount: 1, expectedCount: 1 });
  const { done } = setup();
  fireEvent.change(screen.getByLabelText('Leads and outreach CSV'), {
    target: {
      files: [
        { name: 'outreach.csv', size: 1000, text: async () => csvFile() },
      ],
    },
  });
  await screen.findByRole('checkbox');
  expect(calls.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId('input-individual-batch-name'), {
    target: { value: 'CSV outreach cohort' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Import pending drafts' }),
  );
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(calls.save.mock.calls[0][0]).toMatchObject({
    organizationId: payload().organizationId,
    leadIds: ['00Q000000000001AAA'],
    complete: true,
    drafts: [
      {
        leadId: '00Q000000000001AAA',
        steps: [
          { body: expect.stringContaining('"Quoted" second line') },
          { body: 'Different follow-up' },
          { body: 'Personal breakup' },
        ],
      },
    ],
  });
});
