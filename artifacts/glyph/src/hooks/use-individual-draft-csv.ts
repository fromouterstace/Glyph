import { useMemo, useState, useRef } from 'react';

const MAX_CSV_BYTES = 8 * 1024 * 1024;
import { parseDraftCsv } from '@/lib/individual-draft-csv';
import type { DraftImportFile } from '@/lib/individual-draft-import';
import { useCsvRepair } from './use-csv-repair';

export const wizardErrorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.';

function newCohortId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const normalizedId = (id: string) => id.trim().slice(0, 15);

export type CsvMatch = {
  duplicateCount: number;
  missing: string[];
  extra: string[];
  exact: boolean;
  count: number;
};

export function matchCsvToSelection(
  file: DraftImportFile,
  selectedIds: string[],
): CsvMatch {
  const rowIds = file.drafts.map((draft) => normalizedId(draft.leadId));
  const selected = selectedIds.map(normalizedId);
  const rowSet = new Set(rowIds);
  const selectedSet = new Set(selected);
  const exact =
    rowIds.length === selected.length &&
    rowSet.size === rowIds.length &&
    selectedSet.size === selected.length &&
    selected.every((id) => rowSet.has(id));
  return {
    duplicateCount: rowIds.length - rowSet.size,
    missing: selected.filter((id) => !rowSet.has(id)),
    extra: rowIds.filter((id) => !selectedSet.has(id)),
    exact,
    count: rowIds.length,
  };
}

export function useIndividualDraftCsv(
  organizationId: string,
  selectedIds: string[],
) {
  const [csvFile, setCsvFile] = useState<DraftImportFile | null>(null);
  const [csvName, setCsvName] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [parsingCsv, setParsingCsv] = useState(false);
  const upload = useRef(0);
  // One cohort identity per wizard instance: stable across re-uploads and retries,
  // distinct from any other cohort sharing the same organization and Leads.
  const [cohortId] = useState(newCohortId);
  const repair = useCsvRepair(
    async () => organizationId,
    async (raw) => {
      const ticket = upload.current;
      setCsvFile(null);
      setCsvError(null);
      const parsed = await parseDraftCsv(raw, async () => organizationId);
      if (ticket !== upload.current)
        throw new Error('A newer upload replaced this CSV review.');
      if (parsed.organizationId.slice(0, 15) !== organizationId.slice(0, 15))
        throw new Error(
          'This CSV belongs to a different Salesforce organization.',
        );
      setCsvFile({ ...parsed, externalId: cohortId });
    },
    organizationId,
  );
  const selectionKey = selectedIds.join(',');
  const csvMatch = useMemo(
    () =>
      csvFile
        ? matchCsvToSelection(
            csvFile,
            selectionKey ? selectionKey.split(',') : [],
          )
        : null,
    [csvFile, selectionKey],
  );

  function resetCsv() {
    upload.current++;
    repair.dismiss();
    setCsvFile(null);
    setCsvName('');
    setCsvError(null);
  }

  async function loadCsv(file?: File) {
    resetCsv();
    const ticket = upload.current;
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setCsvError('Choose a CSV file to stage individualized drafts.');
      return;
    }
    if (typeof file.size === 'number' && file.size > MAX_CSV_BYTES) {
      setCsvError('Choose a CSV file of 8 MB or less.');
      return;
    }
    setParsingCsv(true);
    let raw = '';
    try {
      raw = await file.text();
      if (ticket !== upload.current) return;
      const parsed = await parseDraftCsv(raw, async () => organizationId);
      if (ticket !== upload.current) return;
      if (parsed.organizationId.slice(0, 15) !== organizationId.slice(0, 15)) {
        throw new Error(
          'This CSV belongs to a different Salesforce organization.',
        );
      }
      setCsvFile({ ...parsed, externalId: cohortId });
      setCsvName(file.name);
    } catch (error) {
      if (ticket !== upload.current) return;
      setCsvError(wizardErrorMessage(error));
      if (raw) await repair.start(raw);
    } finally {
      if (ticket === upload.current) setParsingCsv(false);
    }
  }

  return {
    repair,
    csvFile,
    csvName,
    csvError,
    parsingCsv:
      parsingCsv || ['scanning', 'lookup', 'applying'].includes(repair.status),
    csvMatch,
    loadCsv,
    resetCsv,
  };
}

export type IndividualDraftCsv = ReturnType<typeof useIndividualDraftCsv>;
