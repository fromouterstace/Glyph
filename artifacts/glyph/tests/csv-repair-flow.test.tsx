import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIndividualDraftCsv } from '@/hooks/use-individual-draft-csv';
import {
  repairCsv,
  repairFile,
  repairLead,
  repairOrg,
  repairResponse,
  originalBody,
} from './helpers/csv-repair-fixture';

const api = vi.hoisted(() => ({ review: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  reviewSalesforceCsvRepair: api.review,
}));
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  api.review.mockReset().mockResolvedValue(repairResponse());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('automatically proposes repairs but cannot produce ingestible drafts before approval', async () => {
  const { result } = renderHook(() =>
    useIndividualDraftCsv(repairOrg, [repairLead]),
  );
  await act(async () =>
    result.current.loadCsv(repairFile(repairCsv('', true))),
  );
  expect(api.review).toHaveBeenCalledOnce();
  expect(api.review.mock.calls[0][0]).toEqual({
    organizationId: repairOrg,
    rows: [{ row: 2, leadId: '', email: 'person@example.invalid' }],
  });
  expect(result.current.csvFile).toBeNull();
  expect(result.current.repair.selectedFixes).toEqual([]);
  act(() =>
    result.current.repair.proposals.forEach((proposal) =>
      result.current.repair.toggleFix(proposal.id),
    ),
  );
  await act(async () => result.current.repair.approveSelected());
  expect(result.current.repair.status).toBe('ready');
  expect(result.current.csvMatch?.exact).toBe(true);
  expect(result.current.csvFile?.drafts[0].steps[0].body).toBe(originalBody);
  expect(
    result.current.csvFile?.drafts[0].steps.map((step) => step.delayDays),
  ).toEqual([0, 2, 4]);
});
it('keeps extra rows visible as an audience mismatch, never trimming the CSV', async () => {
  const { result } = renderHook(() =>
    useIndividualDraftCsv(repairOrg, ['00Q000000000002AAA']),
  );
  await act(async () =>
    result.current.loadCsv(repairFile(repairCsv('', true))),
  );
  act(() =>
    result.current.repair.proposals.forEach((proposal) =>
      result.current.repair.toggleFix(proposal.id),
    ),
  );
  await act(async () => result.current.repair.approveSelected());
  expect(result.current.csvFile?.drafts).toHaveLength(1);
  expect(result.current.csvMatch).toMatchObject({
    exact: false,
    extra: [repairLead.slice(0, 15)],
    missing: ['00Q000000000002'],
  });
});
it('does not turn lookup failures into accepted or ingestible repairs', async () => {
  api.review.mockRejectedValue(
    new Error('Salesforce is rate limited. Retry later.'),
  );
  const { result } = renderHook(() =>
    useIndividualDraftCsv(repairOrg, [repairLead]),
  );
  await act(async () => result.current.loadCsv(repairFile(repairCsv())));
  expect(result.current.repair.error).toContain('rate limited');
  expect(result.current.csvFile).toBeNull();
  expect(api.review).toHaveBeenCalledOnce();
});
it('ignores an older upload response even when cancellation is not honored', async () => {
  let resolve!: (value: ReturnType<typeof repairResponse>) => void;
  api.review.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { result } = renderHook(() =>
    useIndividualDraftCsv(repairOrg, [repairLead]),
  );
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.loadCsv(repairFile(repairCsv()));
  });
  await waitFor(() => expect(api.review).toHaveBeenCalledOnce());
  await act(async () =>
    result.current.loadCsv(repairFile(repairCsv(repairLead))),
  );
  await act(async () => {
    resolve(repairResponse());
    await pending;
  });
  expect(result.current.repair.status).toBe('idle');
  expect(result.current.csvMatch?.exact).toBe(true);
});
it('does not call Salesforce for a valid CSV or a header-only repair', async () => {
  const { result } = renderHook(() =>
    useIndividualDraftCsv(repairOrg, [repairLead]),
  );
  await act(async () =>
    result.current.loadCsv(repairFile(repairCsv(repairLead))),
  );
  expect(result.current.csvMatch?.exact).toBe(true);
  await act(async () =>
    result.current.loadCsv(repairFile(repairCsv(repairLead, true))),
  );
  expect(result.current.repair.proposals).toHaveLength(7);
  expect(api.review).not.toHaveBeenCalled();
});
it('invalidates prior suggestions and approval when a deliberate retry fails', async () => {
  const { result } = renderHook(() =>
    useIndividualDraftCsv(repairOrg, [repairLead]),
  );
  await act(async () => result.current.loadCsv(repairFile(repairCsv())));
  act(() => result.current.repair.toggleFix('lead-2'));
  api.review.mockRejectedValue(new Error('Quota cooldown'));
  await act(async () => result.current.repair.retryLookup());
  expect(result.current.repair.proposals).toEqual([]);
  expect(result.current.repair.selectedFixes).toEqual([]);
  expect(result.current.csvFile).toBeNull();
});
it('discards a lookup after the Salesforce organization changes', async () => {
  let resolve!: (value: ReturnType<typeof repairResponse>) => void;
  api.review.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { result, rerender } = renderHook(
    ({ org }) => useIndividualDraftCsv(org, [repairLead]),
    { initialProps: { org: repairOrg } },
  );
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.loadCsv(repairFile(repairCsv()));
  });
  await waitFor(() => expect(api.review).toHaveBeenCalledOnce());
  rerender({ org: '00D000000000002AAA' });
  await act(async () => {
    resolve(repairResponse());
    await pending;
  });
  expect(result.current.repair.proposals).toEqual([]);
  expect(result.current.repair.status).toBe('idle');
  expect(result.current.csvFile).toBeNull();
});
