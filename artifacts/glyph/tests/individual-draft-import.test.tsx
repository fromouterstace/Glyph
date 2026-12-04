import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { IndividualDraftImport } from '@/components/individual-draft-import';
import {
  parseDraftImport,
  draftImportRequests,
} from '@/lib/individual-draft-import';

const calls = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  getListIndividualSequencesQueryKey: () => ['/api/glyph/individual-sequences'],
  importIndividualDrafts: calls.save,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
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
async function choose(value: unknown) {
  fireEvent.change(screen.getByLabelText('Draft batch JSON'), {
    target: {
      files: [{ size: 1000, text: async () => JSON.stringify(value) }],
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
    draftImportRequests(parseDraftImport(JSON.stringify(payload())))[0],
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
