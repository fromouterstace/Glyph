import { useRef } from 'react';
import { CsvRepairReview } from '@/components/csv-repair-review';
import { FileUp } from 'lucide-react';
import type { CsvMatch } from '@/hooks/use-individual-draft-csv';
import type { SequenceCreationWizardState } from '@/hooks/use-sequence-creation-wizard';

const plural = (count: number, suffix = 's') => (count === 1 ? '' : suffix);

function MismatchList({ match }: { match: CsvMatch }) {
  const { missing, extra, duplicateCount } = match;
  const none = !missing.length && !extra.length && !duplicateCount;
  return (
    <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
      {!!missing.length && (
        <li>
          {missing.length} selected Lead{plural(missing.length)} missing from
          the CSV.
        </li>
      )}
      {!!extra.length && (
        <li>
          {extra.length} CSV row{plural(extra.length)} are not selected.
        </li>
      )}
      {!!duplicateCount && (
        <li>
          {duplicateCount} duplicate normalized ID{plural(duplicateCount)}.
        </li>
      )}
      {none && <li>The CSV row count differs from the selected Lead count.</li>}
    </ul>
  );
}

function CsvMatchStatus({ match }: { match: CsvMatch }) {
  return (
    <div
      className={`mt-3 border p-3 text-sm ${match.exact ? 'border-accent-border bg-accent/35' : 'border-primary/35 bg-primary/[0.035]'}`}
      role={match.exact ? 'status' : 'alert'}
      data-testid="status-csv-lead-match"
    >
      <p className="font-semibold">
        {match.exact
          ? `${match.count} CSV rows match the selected Leads`
          : 'CSV rows must match the selection exactly'}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        IDs are compared using their first 15 characters. No rows may be
        missing, extra or duplicated.
      </p>
      {!match.exact && <MismatchList match={match} />}
    </div>
  );
}

export function IndividualCopy({
  wizard,
}: {
  wizard: SequenceCreationWizardState;
}) {
  const { csv, busy } = wizard;
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <section
      className="border border-border bg-card p-4 sm:p-6"
      data-testid="section-individual-copy"
    >
      <div className="mb-5 border-b border-border pb-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
          Individualized cohort
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold">
          Upload tailored drafts
        </h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Choose the CSV for this exact Lead selection. It is parsed in your
          browser and only validated structured draft data is submitted; the raw
          file is never sent.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.75fr)]">
        <div>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void csv.loadCsv(file);
            }}
            disabled={busy}
            data-testid="input-individual-drafts-csv"
            className="sr-only"
            aria-label="Choose individualized draft CSV"
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy}
            data-testid="button-choose-individual-csv"
            className="flex min-h-36 w-full flex-col items-center justify-center border border-dashed border-input bg-background px-5 py-6 text-center transition hover:border-primary hover:bg-primary/[0.025] disabled:opacity-50"
          >
            <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <FileUp className="size-5" />
            </span>
            <span className="text-sm font-semibold">
              {csv.csvName || 'Choose a CSV file'}
            </span>
            <span className="mt-1 text-xs text-muted-foreground">
              {csv.parsingCsv
                ? 'Reading and validating locally…'
                : 'CSV only · maximum 200 Leads · up to 8 MB'}
            </span>
          </button>
          {csv.csvError && (
            <p
              className="mt-3 text-sm text-destructive"
              role="alert"
              data-testid="status-individual-csv-error"
            >
              {csv.csvError}
            </p>
          )}
          <CsvRepairReview workflow={csv.repair} />
          {csv.csvMatch && <CsvMatchStatus match={csv.csvMatch} />}
        </div>
        <aside
          className="border border-border bg-secondary/35 p-4"
          data-testid="notice-individual-review"
        >
          <p className="text-sm font-semibold">
            Review comes before enrollment
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            This step stages pending individual drafts only. A reviewer must
            approve them before any individual enrollment or sending can begin.
          </p>
          <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
            Include the required Salesforce Lead ID and all three email
            subject/body pairs in the CSV. The parser validates copy, flagged
            rows, organization and duplicate IDs locally.
          </p>
        </aside>
      </div>
    </section>
  );
}
