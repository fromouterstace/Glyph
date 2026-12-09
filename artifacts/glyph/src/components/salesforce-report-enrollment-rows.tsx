import type {
  SalesforceReportPage,
  SalesforceReportRecipient,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import {
  REPORT_SELECTION_LIMIT,
  type ChosenReport,
  type QueryView,
  type ServedPage,
} from '@/components/salesforce-report-enrollment-state';

export function RecipientPanel({
  report,
  query,
  data,
  selected,
  busy,
  offset,
  canGoBack,
  onPage,
  toggle,
  selectAll,
  selectAllReport,
  selectingAll,
  clear,
}: {
  report: ChosenReport;
  query: QueryView<SalesforceReportPage>;
  data?: ServedPage;
  selected: string[];
  busy: boolean;
  offset: number;
  canGoBack: boolean;
  onPage: (next: number | null) => void;
  toggle: (id: string) => void;
  selectAll: () => void;
  selectAllReport: () => Promise<void>;
  selectingAll: boolean;
  clear: () => void;
}) {
  const locked = busy || query.isFetching;
  return (
    <section
      className="space-y-2 border-l-2 border-primary/40 pl-3"
      data-testid="report-recipients"
    >
      <h3 className="font-semibold">{data?.name ?? report.name}</h3>
      {data && !query.isError && (
        <ReportSelectionActions
          rows={data.recipients}
          totalRecipients={data.returnedRecipients}
          selected={selected}
          disabled={locked}
          complete={data.complete}
          selectingAll={selectingAll}
          selectAll={selectAll}
          selectAllReport={selectAllReport}
          clear={clear}
        />
      )}
      <RecipientBody
        query={query}
        data={query.isFetching ? undefined : data}
        selected={selected}
        busy={busy}
        offset={offset}
        toggle={toggle}
      />
      <div className="flex gap-3">
        {canGoBack && (
          <button
            type="button"
            data-testid="button-recipients-previous"
            disabled={locked}
            onClick={() => onPage(null)}
          >
            Previous rows
          </button>
        )}
        {data?.nextOffset != null && (
          <button
            type="button"
            data-testid="button-recipients-next"
            disabled={locked}
            onClick={() => onPage(data.nextOffset)}
          >
            Next rows
          </button>
        )}
      </div>
    </section>
  );
}
function ReportSelectionActions({
  rows,
  totalRecipients,
  selected,
  disabled,
  complete,
  selectingAll,
  selectAll,
  selectAllReport,
  clear,
}: {
  rows: SalesforceReportRecipient[];
  totalRecipients: number;
  selected: string[];
  disabled: boolean;
  complete: boolean;
  selectingAll: boolean;
  selectAll: () => void;
  selectAllReport: () => Promise<void>;
  clear: () => void;
}) {
  const eligible = rows.filter((row) => !row.disabledReason && row.email);
  const selectedIds = new Set(selected.map((id) => id.slice(0, 15)));
  const allSelected = eligible.every((row) =>
    selectedIds.has(row.id.slice(0, 15)),
  );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="border border-border px-3 py-1 disabled:opacity-40"
        data-testid="button-select-all-recipient-page"
        disabled={
          disabled || allSelected || selected.length >= REPORT_SELECTION_LIMIT
        }
        onClick={selectAll}
      >
        Select eligible on this page ({rows.length} rows)
      </button>
      <button
        type="button"
        className="border border-primary bg-primary/5 px-3 py-1 font-semibold disabled:opacity-40"
        data-testid="button-select-all-report-recipients"
        disabled={
          disabled ||
          selectingAll ||
          !complete ||
          selected.length >= REPORT_SELECTION_LIMIT
        }
        onClick={() => {
          void selectAllReport();
        }}
      >
        {selectingAll
          ? 'Loading all report recipients…'
          : `Select eligible across all ${totalRecipients.toLocaleString()} report rows`}
      </button>
      <button
        type="button"
        className="underline disabled:opacity-40"
        disabled={disabled || !selected.length}
        onClick={clear}
      >
        Clear report selection
      </button>
      <p className="text-xs text-muted-foreground">
        The first button selects only the visible page. The report-wide button
        loads every page (up to 2,000 rows) and selects only eligible people.
        Report-wide selection requires a complete report. Review the selected
        count and confirm permission separately before enrollment.
      </p>
    </div>
  );
}

export function RecipientBody({
  query,
  data,
  selected,
  busy,
  offset,
  toggle,
}: {
  query: QueryView<SalesforceReportPage>;
  data?: ServedPage;
  selected: string[];
  busy: boolean;
  offset: number;
  toggle: (id: string) => void;
}) {
  if (query.isError)
    return (
      <div role="alert">
        {errorText(query.error)}{' '}
        <button
          type="button"
          data-testid="button-retry-recipients"
          onClick={() => {
            void query.refetch();
          }}
        >
          Retry report rows
        </button>
      </div>
    );
  if (!data)
    return (
      <p role="status" data-testid="status-report-rows-loading">
        Loading report rows…
      </p>
    );
  return (
    <>
      <p role="status" className="text-xs text-muted-foreground">
        Showing rows {offset + 1}–{offset + data.recipients.length} of{' '}
        {data.returnedRecipients} returned by Salesforce.
      </p>
      {!data.complete && (
        <p
          role="alert"
          data-testid="text-report-partial"
          className="border border-destructive/30 p-2 text-xs"
        >
          Partial results: Salesforce returned only some rows of this report.
          Only the displayed rows can be selected. Refine the report filters in
          Salesforce to reach people not shown.
        </p>
      )}
      <RecipientRows
        rows={data.recipients}
        selected={selected}
        busy={busy}
        toggle={toggle}
      />
    </>
  );
}

export function RecipientRows({
  rows,
  selected,
  busy,
  toggle,
}: {
  rows: SalesforceReportRecipient[];
  selected: string[];
  busy: boolean;
  toggle: (id: string) => void;
}) {
  if (!rows.length)
    return <p>This report page has no Leads or Contacts to show.</p>;
  const full = selected.length >= REPORT_SELECTION_LIMIT;
  return (
    <ul className="max-h-80 divide-y divide-border overflow-auto border border-border">
      {rows.map((r) => (
        <RecipientRow
          key={r.id}
          row={r}
          on={selected.includes(r.id)}
          locked={busy || full}
          busy={busy}
          toggle={toggle}
        />
      ))}
    </ul>
  );
}

export function RecipientRow({
  row,
  on,
  locked,
  busy,
  toggle,
}: {
  row: SalesforceReportRecipient;
  on: boolean;
  locked: boolean;
  busy: boolean;
  toggle: (id: string) => void;
}) {
  const reason = row.disabledReason ?? (row.email ? null : 'No email address');
  return (
    <li className="p-2" data-testid={`row-recipient-${row.id}`}>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          aria-label={`Select ${row.email || row.lastName}`}
          checked={on && !reason}
          disabled={!!reason || (on ? busy : locked)}
          onChange={() => toggle(row.id)}
        />
        <span>
          <strong>
            {[row.firstName, row.lastName].filter(Boolean).join(' ')}
          </strong>{' '}
          <span className="font-mono text-[10px] uppercase text-muted-foreground">
            {row.objectName}
          </span>{' '}
          · {row.email || 'No email'}
          <br />
          {row.company}
          {reason && <span className="block text-destructive">{reason}</span>}
        </span>
      </label>
    </li>
  );
}
