import { useState, type FormEvent, type RefObject } from 'react';
import type { SalesforceReportList } from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { PUBLISHED_GLYPH_ORIGIN } from '@/lib/tracking-origin';
import {
  REPORT_SELECTION_LIMIT,
  type ChosenReport,
  type ListPage,
  type QueryView,
  type View,
} from '@/components/salesforce-report-enrollment-state';

export function AdminGate({ access }: { access: View['access'] }) {
  const text = access.isPending
    ? 'Checking administrator access…'
    : access.isError
      ? 'Could not check administrator access.'
      : 'A Glyph administrator is required to read Salesforce reports through the shared connection.';
  return (
    <div className="mt-3 text-sm" data-testid="report-admin-gate">
      <p role={access.isError ? 'alert' : 'status'}>{text}</p>
      {access.isError && (
        <button
          type="button"
          data-testid="button-retry-report-access"
          onClick={() => {
            void access.refetch();
          }}
        >
          Retry administrator check
        </button>
      )}
    </div>
  );
}

export function ReportIntro() {
  return (
    <>
      <p>
        Pick a Salesforce report, then choose Leads or Contacts from its rows.
        Select-all can include up to 2,000 eligible recipients across a complete
        report. Nothing is imported or emailed until you confirm permission and
        press enroll.
      </p>
      <p
        className="text-xs text-muted-foreground"
        data-testid="text-report-requirements"
      >
        Reports must be tabular or summary reports with detail rows and an
        explicit Lead ID or Contact ID column. Summary-only, joined and other
        unsupported reports are rejected.
      </p>
      <p className="text-xs text-muted-foreground">
        Salesforce limits detailed report results, so only the rows returned
        here can be selected. If people are missing, refine the report filters
        in Salesforce. Opted-out, converted or email-less rows cannot be
        enrolled. Eligibility is rechecked by Glyph at enrollment.
      </p>
    </>
  );
}

export function ReportSearch({
  inputRef,
  busy,
  fetching,
  onSearch,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  fetching: boolean;
  onSearch: (value: string) => void;
}) {
  const [search, setSearch] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(search);
      }}
      className="flex gap-2"
    >
      <input
        ref={inputRef}
        aria-label="Search Salesforce reports"
        data-testid="input-report-search"
        maxLength={100}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        disabled={busy}
        className="min-w-0 flex-1 border border-input bg-background px-2 py-1"
        placeholder="Search reports by name"
      />
      <button
        type="submit"
        data-testid="button-report-search"
        disabled={busy || fetching}
        className="border border-border px-3"
      >
        Search reports
      </button>
    </form>
  );
}

export function ReportList({
  query,
  listPage,
  activeId,
  busy,
  onChoose,
  onPage,
}: {
  query: QueryView<SalesforceReportList>;
  listPage: ListPage;
  activeId?: string;
  busy: boolean;
  onChoose: (r: ChosenReport) => void;
  onPage: (p: ListPage) => void;
}) {
  if (query.isPending) return <p role="status">Loading Salesforce reports…</p>;
  if (query.isError)
    return (
      <div role="alert">
        {errorText(query.error)}{' '}
        <button
          type="button"
          data-testid="button-retry-reports"
          onClick={() => {
            void query.refetch();
          }}
        >
          Retry report search
        </button>
      </div>
    );
  const data = query.data;
  if (!data) return null;
  const locked = busy || query.isFetching;
  return (
    <>
      {data.reports.length ? (
        <ul
          className="max-h-56 divide-y divide-border overflow-auto border border-border"
          data-testid="list-reports"
        >
          {data.reports.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-testid={`button-report-${r.id}`}
                aria-pressed={activeId === r.id}
                disabled={locked}
                onClick={() =>
                  onChoose({
                    id: r.id,
                    name: r.name,
                    organizationId: data.organizationId,
                  })
                }
                className={`block w-full p-2 text-left ${activeId === r.id ? 'bg-primary/[0.08] font-semibold' : 'hover:bg-muted'}`}
              >
                {r.name}
                <span className="block text-xs font-normal text-muted-foreground">
                  {r.folder}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No Salesforce reports match this search.</p>
      )}
      <ReportPager
        listPage={listPage}
        nextAfter={data.nextAfter}
        locked={locked}
        onPage={onPage}
      />
    </>
  );
}

export function ReportPager({
  listPage,
  nextAfter,
  locked,
  onPage,
}: {
  listPage: ListPage;
  nextAfter: string | null;
  locked: boolean;
  onPage: (p: ListPage) => void;
}) {
  const back = () => {
    const trail = listPage.trail.slice(0, -1);
    onPage({ search: listPage.search, after: trail[trail.length - 1], trail });
  };
  return (
    <div className="flex gap-3">
      {listPage.after && (
        <button
          type="button"
          data-testid="button-reports-previous"
          disabled={locked}
          onClick={back}
        >
          Previous reports
        </button>
      )}
      {nextAfter && (
        <button
          type="button"
          data-testid="button-reports-next"
          disabled={locked}
          onClick={() =>
            onPage({
              search: listPage.search,
              after: nextAfter,
              trail: [...listPage.trail, nextAfter],
            })
          }
        >
          More reports
        </button>
      )}
    </div>
  );
}

export function EnrollForm({
  count,
  confirmed,
  busy,
  unavailable,
  preview,
  onConfirm,
  onSubmit,
}: {
  count: number;
  confirmed: boolean;
  busy: boolean;
  unavailable: boolean;
  preview: boolean;
  onConfirm: (value: boolean) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const blocked = busy || !count || unavailable;
  return (
    <form onSubmit={onSubmit} className="space-y-2">
      <p aria-live="polite" data-testid="text-report-selected-count">
        {count.toLocaleString()}/{REPORT_SELECTION_LIMIT.toLocaleString()}{' '}
        people selected for enrollment
      </p>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          data-testid="checkbox-report-permission"
          checked={confirmed}
          disabled={blocked}
          onChange={(e) => onConfirm(e.target.checked)}
        />
        I have permission to email these people automatically and share their
        imported contact details in Glyph.
      </label>
      <button
        type="submit"
        data-testid="button-report-enroll"
        disabled={blocked || !confirmed || preview}
        aria-describedby={preview ? 'report-enrollment-preview' : undefined}
        className="rounded-sm bg-primary px-3 py-2 text-primary-foreground disabled:opacity-40"
      >
        {busy ? 'Importing and enrolling…' : 'Import and enroll selected'}
      </button>
      {preview && <PreviewNotice />}
    </form>
  );
}

export function PreviewNotice() {
  return (
    <div
      id="report-enrollment-preview"
      role="status"
      data-testid="report-enrollment-preview"
      className="border border-primary/30 bg-primary/[0.06] p-3"
    >
      <p className="font-semibold">
        Not enrolled: automatic enrollment is unavailable in Preview.
      </p>
      <p>
        You can browse reports here. To enroll, open the published app, choose
        an active sequence you own and select people there. Preview selections
        do not transfer.
      </p>
      <a
        href={`${PUBLISHED_GLYPH_ORIGIN}/sequences`}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="link-published-sequences"
        className="font-semibold text-primary underline"
      >
        Open published Glyph sequences
      </a>
    </div>
  );
}

export function EnrollOutcome({
  error,
  message,
}: {
  error: unknown;
  message: string | null;
}) {
  return (
    <>
      {error != null && (
        <p role="alert">
          {errorText(error)} Refresh sequence history before retrying if the
          result is uncertain.
        </p>
      )}
      {message && (
        <p role="status" data-testid="text-report-enroll-result">
          {message}
        </p>
      )}
    </>
  );
}
