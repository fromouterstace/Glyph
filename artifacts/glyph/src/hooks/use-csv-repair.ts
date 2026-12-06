import { useCallback, useEffect, useRef, useState } from 'react';
import {
  reviewSalesforceCsvRepair,
  type SalesforceCsvRepairReview,
} from '@workspace/api-client-react';
import {
  scanCsvForRepair,
  csvRepairLookupRows,
  csvRepairSuggestions,
  applyCsvRepairs,
  assertCsvRepairOrganization,
  type CsvRepairScan,
} from '@/lib/csv-repair';
import type { CsvRepairWorkflow } from './csv-repair-types';

const message = (error: unknown) =>
  error instanceof Error ? error.message : 'CSV review could not complete.';

export function useCsvRepair(
  getOrganizationId: () => Promise<string>,
  onRepaired: (raw: string) => Promise<void>,
  scope = '',
) {
  const [status, setStatus] = useState<CsvRepairWorkflow['status']>('idle');
  const [scan, setScan] = useState<CsvRepairScan | null>(null);
  const [review, setReview] = useState<SalesforceCsvRepairReview | null>(null);
  const [selectedFixes, setSelectedFixes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [reviewScope, setReviewScope] = useState(scope);
  const raw = useRef('');
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const callbacks = useRef({ getOrganizationId, onRepaired });
  useEffect(() => {
    callbacks.current = { getOrganizationId, onRepaired };
  }, [getOrganizationId, onRepaired]);
  // A different identity gets a fresh review, not the previous identity's form.
  if (reviewScope !== scope) {
    setReviewScope(scope);
    setScan(null);
    setReview(null);
    setSelectedFixes([]);
    setError(null);
    setStatus('idle');
    setRevision((value) => value + 1);
  }
  const proposals = scan ? csvRepairSuggestions(scan, review) : [];

  const dismiss = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    raw.current = '';
    setScan(null);
    setReview(null);
    setSelectedFixes([]);
    setError(null);
    setStatus('idle');
    setRevision((value) => value + 1);
  }, []);
  const cancel = useCallback(() => {
    generation.current++;
    controller.current?.abort();
  }, []);
  useEffect(() => cancel, [scope, cancel]);

  async function lookup(current: CsvRepairScan, ticket: number) {
    const rows = csvRepairLookupRows(current);
    if (!rows.length) return;
    setStatus('lookup');
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const organizationId = await callbacks.current.getOrganizationId();
    if (ticket !== generation.current) return;
    assertCsvRepairOrganization(current, organizationId);
    const result = await reviewSalesforceCsvRepair(
      { organizationId, rows },
      { signal: abort.signal },
    );
    if (ticket !== generation.current) return;
    if (result.organizationId.slice(0, 15) !== organizationId.slice(0, 15))
      throw new Error(
        'The Salesforce organization changed. Scan the CSV again.',
      );
    setReview(result);
    setSelectedFixes([]);
    setRevision((value) => value + 1);
  }

  async function start(value: string) {
    dismiss();
    const ticket = generation.current;
    raw.current = value;
    setStatus('scanning');
    try {
      const current = scanCsvForRepair(value);
      setScan(current);
      await lookup(current, ticket);
      if (ticket === generation.current) setStatus('review');
    } catch (cause) {
      if (ticket === generation.current) {
        setError(message(cause));
        setStatus('error');
      }
    }
  }

  async function retryLookup() {
    if (!scan) return;
    const ticket = ++generation.current;
    setError(null);
    setReview(null);
    setSelectedFixes([]);
    setRevision((value) => value + 1);
    try {
      await lookup(scan, ticket);
      if (ticket === generation.current) setStatus('review');
    } catch (cause) {
      if (ticket === generation.current) {
        setError(message(cause));
        setStatus('error');
      }
    }
  }

  async function approveSelected() {
    if (!scan || !selectedFixes.length) return;
    const ticket = ++generation.current;
    setStatus('applying');
    setError(null);
    try {
      if (review) {
        const organizationId = await callbacks.current.getOrganizationId();
        if (ticket !== generation.current) return;
        if (organizationId.slice(0, 15) !== review.organizationId.slice(0, 15))
          throw new Error(
            'The Salesforce organization changed. Start a fresh CSV review.',
          );
      }
      const updated = applyCsvRepairs(
        scan,
        proposals.filter((proposal) => selectedFixes.includes(proposal.id)),
      );
      raw.current = updated;
      const rescanned = scanCsvForRepair(updated);
      setScan(rescanned);
      setReview(null);
      setSelectedFixes([]);
      setRevision((value) => value + 1);
      await callbacks.current.onRepaired(updated);
      if (ticket === generation.current) setStatus('ready');
    } catch (cause) {
      if (ticket === generation.current) {
        setError(message(cause));
        setStatus('review');
      }
    }
  }

  function toggleFix(id: string) {
    setSelectedFixes((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }
  function downloadCsv() {
    if (!raw.current) return;
    const url = URL.createObjectURL(
      new Blob([raw.current], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'glyph-reviewed-outreach.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const workflow: CsvRepairWorkflow = {
    status,
    scan,
    review,
    proposals,
    selectedFixes,
    error,
    revision,
    toggleFix,
    approveSelected,
    retryLookup,
    downloadCsv,
    dismiss,
  };
  return { ...workflow, start };
}
