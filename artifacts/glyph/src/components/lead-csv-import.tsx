import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import {
  useImportCrmLeads,
  type CrmLeadImportResult,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import {
  MAX_CSV_RECORDS,
  TEMPLATE_URL,
  fileProblem,
  invalidateLeadQueries,
  readFileText,
} from '@/lib/lead-import';
import {
  LeadImportSummary,
  LeadImportTable,
} from '@/components/lead-import-preview';

type Picked = { name: string; csv: string | null };

type LeadCsvProps = {
  onImported: () => void;
  onCancel: () => void;
  onBusyChange: (busy: boolean) => void;
};

function useLeadCsvImport({ onImported, onBusyChange }: LeadCsvProps) {
  const qc = useQueryClient();
  const run = useImportCrmLeads();
  // Every file change bumps the token; late reads and callbacks for older tokens are dropped.
  const token = useRef(0);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [result, setResult] = useState<CrmLeadImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // onBusyChange is a stable state setter from LeadActions.
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  async function choose(file: File | undefined) {
    const t = ++token.current;
    setResult(null);
    setProblem(null);
    setBusy(false);
    setPicked(file ? { name: file.name, csv: null } : null);
    if (!file) return;
    const bad = fileProblem(file);
    if (bad) return setProblem(bad);
    try {
      const csv = await readFileText(file);
      if (t !== token.current) return;
      setPicked({ name: file.name, csv });
    } catch {
      if (t === token.current)
        setProblem(
          'This file is not valid UTF-8. Re-save it as CSV UTF-8 and choose it again.',
        );
    }
  }

  function send(commit: boolean) {
    const csv = picked?.csv;
    if (!csv || busy) return;
    const t = token.current;
    setBusy(true);
    setProblem(null);
    if (!commit) setResult(null);
    run.mutate(
      { data: { csv, commit } },
      {
        onSuccess: (r) => {
          if (t !== token.current) return;
          setBusy(false);
          setResult(r);
          if (r.committed) {
            invalidateLeadQueries(qc);
            onImported();
          }
        },
        onError: (e) => {
          if (t !== token.current) return;
          setBusy(false);
          setProblem(errorText(e));
          if (commit) setResult(null);
        },
      },
    );
  }

  const committed = !!result?.committed;
  const canCommit =
    !!result && !committed && result.invalid === 0 && result.ready > 0 && !busy;
  return { picked, result, problem, busy, committed, canCommit, choose, send };
}

export function LeadCsvImport(props: LeadCsvProps) {
  const { onCancel } = props;
  const { picked, result, problem, busy, committed, canCommit, choose, send } =
    useLeadCsvImport(props);
  return (
    <section
      aria-label="Import leads from CSV"
      data-testid="panel-lead-import"
      className="min-w-0 max-w-full space-y-3 border-b border-border bg-secondary/30 p-4"
    >
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex min-w-0 max-w-full flex-1 basis-64 flex-col gap-1 font-medium">
          CSV file (UTF-8, up to 200,000 bytes and {MAX_CSV_RECORDS} rows)
          <input
            type="file"
            accept=".csv,text/csv"
            data-testid="input-import-file"
            disabled={busy}
            onChange={(e) => void choose(e.target.files?.[0])}
            className="w-full min-w-0 max-w-full text-xs file:mr-2 file:rounded-sm file:border file:border-border file:bg-card file:px-2 file:py-1"
          />
        </label>
        <a
          href={TEMPLATE_URL}
          download="glyph-leads-template.csv"
          data-testid="link-import-template"
          className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
        >
          <Download className="size-3.5" /> Template
        </a>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Columns: email (required), firstName, lastName, stage, notes. Leave
        stage blank for Automatic. Existing contacts and repeated emails are
        skipped, never overwritten. Nothing is saved until you confirm the
        preview.
      </p>
      {problem && (
        <p
          role="alert"
          data-testid="text-import-error"
          className="text-xs text-destructive"
        >
          {problem}
        </p>
      )}
      {result && <LeadImportSummary r={result} />}
      {result && result.rows.length > 0 && <LeadImportTable r={result} />}
      <div className="flex flex-wrap gap-2">
        {!result && (
          <button
            type="button"
            data-testid="button-import-preview"
            disabled={!picked?.csv || busy}
            onClick={() => send(false)}
            className="rounded-sm border border-border bg-card px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {busy ? 'Checking…' : 'Preview'}
          </button>
        )}
        {result && !committed && (
          <button
            type="button"
            data-testid="button-import-commit"
            disabled={!canCommit}
            onClick={() => send(true)}
            className="rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {importButtonLabel(busy, result.ready)}
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          data-testid="button-import-close"
          className="rounded-sm border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
        >
          {committed ? 'Done' : 'Cancel'}
        </button>
      </div>
    </section>
  );
}

function importButtonLabel(busy: boolean, ready: number) {
  return busy ? 'Importing…' : `Import ${ready} lead${ready === 1 ? '' : 's'}`;
}
