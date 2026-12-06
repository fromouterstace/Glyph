import { useUser } from '@clerk/react';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  importIndividualDrafts,
  getListIndividualSequencesQueryKey,
  listSalesforceObjects,
} from '@workspace/api-client-react';
import { isPreview } from './salesforce-report-enrollment-state';
import {
  draftImportRequests,
  type DraftImportFile,
} from '@/lib/individual-draft-import';
import { errorText } from '@/lib/glyph';
import { parseDraftCsv } from '@/lib/individual-draft-csv';
import { useCsvRepair } from '@/hooks/use-csv-repair';
import { CsvRepairReview } from '@/components/csv-repair-review';

function IndividualDraftImportForm({ onImported }: { onImported: () => void }) {
  const cache = useQueryClient();
  const [file, setFile] = useState<DraftImportFile | null>(null);
  const [batchName, setBatchName] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const selection = useRef(0);
  const repair = useCsvRepair(
    async () => (await listSalesforceObjects()).organizationId,
    async (raw) => {
      const token = selection.current;
      setFile(null);
      setConfirmed(false);
      setError('');
      const parsed = await parseDraftCsv(
        raw,
        async () => (await listSalesforceObjects()).organizationId,
      );
      if (token !== selection.current)
        throw new Error('A newer upload replaced this CSV review.');
      draftImportRequests(parsed);
      setFile(parsed);
    },
  );
  useEffect(() => () => controller.current?.abort(), []);
  const refresh = () =>
    cache.invalidateQueries({
      predicate: ({ queryKey }) =>
        typeof queryKey[0] === 'string' &&
        queryKey[0].startsWith(getListIndividualSequencesQueryKey()[0]),
    });
  async function chooseFile(picked: File | undefined) {
    const token = ++selection.current;
    repair.dismiss();
    setFile(null);
    setConfirmed(false);
    setMessage('');
    setError('');
    if (!picked) return;
    let raw = '';
    try {
      if (!picked.name.toLowerCase().endsWith('.csv'))
        throw new Error('Choose a CSV file. JSON uploads are not supported.');
      if (picked.size > 8_000_000)
        throw new Error('The file must be smaller than 8 MB.');
      raw = await picked.text();
      if (token !== selection.current) return;
      const parsed = await parseDraftCsv(
        raw,
        async () => (await listSalesforceObjects()).organizationId,
      );
      draftImportRequests(parsed);
      if (token === selection.current) setFile(parsed);
    } catch (cause) {
      if (token === selection.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Invalid import file. Use a CSV under 8 MB with 1–200 unique Salesforce Lead IDs and three complete emails.',
        );
        if (raw) await repair.start(raw);
      }
    }
  }
  async function save() {
    if (!file || !batchName.trim() || !confirmed || busy) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError('');
    try {
      for (const request of draftImportRequests(file, batchName)) {
        abort.signal.throwIfAborted();
        const result = await importIndividualDrafts(request, {
          signal: abort.signal,
        });
        setMessage(
          `${result.stagedCount}/${result.expectedCount} individual drafts saved.`,
        );
      }
      await refresh();
      onImported();
      setMessage(
        `Import complete: ${file.drafts.length} individual sequences saved. Nothing approved, enrolled, or sent.`,
      );
      setFile(null);
      setConfirmed(false);
    } catch (cause) {
      setError(
        `${abort.signal.aborted ? 'Import stopped.' : errorText(cause)} Earlier saved drafts remain. The last request may have saved. Choose the same unchanged file and import again to safely resume without duplicates.`,
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="space-y-3 border border-border bg-card p-4"
      data-testid="individual-draft-import"
    >
      <h2 className="text-sm font-semibold">Import individual drafts</h2>
      <p className="text-xs text-muted-foreground">
        Destination:{' '}
        <strong>
          {isPreview() ? 'Glyph Preview — not the live app' : 'This Glyph app'}
        </strong>{' '}
        ({window.location.host}). Upload your leads-and-outreach CSV. Each
        existing Salesforce Lead becomes a separate pending-review sequence.
        This never approves, enrolls, or sends. Dates use editable intake
        defaults; review them before approval.
      </p>
      <label className="block text-xs font-medium">
        Cohort name
        <input
          value={batchName}
          maxLength={120}
          disabled={busy}
          onChange={(event) => setBatchName(event.target.value)}
          data-testid="input-individual-batch-name"
          className="mt-2 block w-full border border-input bg-background px-2 py-1.5"
          placeholder="Name this outreach cohort"
        />
      </label>
      <label className="block text-xs font-medium">
        Leads and outreach CSV
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          className="mt-2 block w-full text-xs"
          onChange={(event) => void chooseFile(event.target.files?.[0])}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        Required CSV columns: SalesforceLeadId, Email1_Subject, Email1_Body,
        Email2_Subject, Email2_Body, Email3_Breakup_Subject,
        Email3_Breakup_Body. Research columns are preserved when provided.
        Without delay columns, emails default to day 1, day 3 and day 7.
        Explicit Email1_DelayDays, Email2_DelayDays and Email3_DelayDays values
        override these relative waits (0, 2 and 4 days). Uploads must be CSV.
      </p>
      <CsvRepairReview workflow={repair} disabled={busy} />
      {file && (
        <>
          <p className="text-xs">
            {file.drafts.length} sequences ·{' '}
            {file.drafts.reduce((n, d) => n + d.steps.length, 0)} email steps ·
            Salesforce organization {file.organizationId}
          </p>
          <label className="flex gap-2 text-xs">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Save this batch as pending drafts in the destination shown above.
            Existing drafts will not be overwritten.
          </label>
          <button
            type="button"
            disabled={!batchName.trim() || !confirmed || busy}
            onClick={() => void save()}
            className="bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? 'Importing drafts…' : 'Import pending drafts'}
          </button>
        </>
      )}
      {busy && (
        <button
          type="button"
          onClick={() => controller.current?.abort()}
          className="ml-3 text-xs"
        >
          Stop import
        </button>
      )}
      {message && (
        <p role="status" className="text-xs">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

export function IndividualDraftImport(props: { onImported: () => void }) {
  const { user } = useUser();
  return <IndividualDraftImportForm key={user?.id ?? ''} {...props} />;
}
