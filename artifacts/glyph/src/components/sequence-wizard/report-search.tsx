import type { SequenceCreationWizardState } from '@/hooks/use-sequence-creation-wizard';
import { wizardErrorMessage } from '@/hooks/use-individual-draft-csv';

type Props = { wizard: SequenceCreationWizardState };

export function AudienceSource({ wizard }: Props) {
  const { source, changeSource, admin } = wizard.leads;
  return (
    <label className="mb-3 block text-sm font-medium">
      Audience source
      <select
        value={source}
        disabled={wizard.busy || !admin}
        onChange={(event) =>
          changeSource(event.target.value as 'mirror' | 'report')
        }
        data-testid="select-audience-source"
        className="mt-1 block w-full border border-input bg-background p-2"
      >
        <option value="mirror">Saved Salesforce Leads</option>
        <option value="report">Salesforce Report</option>
      </select>
    </label>
  );
}

export function ReportSearch({ wizard }: Props) {
  const { reports, searchReports, chooseReport, admin } = wizard.leads;
  const query = reports.reports;
  const disabled = wizard.busy || !admin || query.isFetching;
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          searchReports();
        }}
      >
        <input
          aria-label="Search Salesforce Reports"
          placeholder="Report name"
          maxLength={100}
          value={reports.text}
          onChange={(event) => reports.setText(event.target.value)}
          disabled={disabled}
          data-testid="input-wizard-report-search"
          className="min-w-0 flex-1 border border-input bg-background p-2 text-sm"
        />
        <button
          type="submit"
          disabled={disabled}
          data-testid="button-wizard-report-search"
          className="border border-border px-3 text-sm disabled:opacity-40"
        >
          Search reports
        </button>
      </form>
      <p className="text-xs text-muted-foreground">
        Searches report names, not Lead names. Report searches and recipient
        loading use Salesforce API calls and cannot run during its quota
        cooldown. No polling or automatic retries. Changing the source or report
        clears your selection.
      </p>
      {query.isFetching && <p role="status">Loading Salesforce reports…</p>}
      {query.isError && <p role="alert">{wizardErrorMessage(query.error)}</p>}
      {reports.search && query.data && !query.isFetching && (
        <ul
          className="max-h-48 space-y-2 overflow-auto"
          data-testid="list-wizard-reports"
        >
          {query.data.reports.map((report) => (
            <li key={report.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => chooseReport(report.id, report.name)}
                data-testid={`button-wizard-report-${report.id}`}
                aria-pressed={reports.chosen?.id === report.id}
                className="w-full border border-border p-2 text-left text-sm aria-pressed:border-primary"
              >
                {report.name}{' '}
                <span className="text-xs text-muted-foreground">
                  {report.folder}
                </span>
              </button>
            </li>
          ))}
          {!query.data.reports.length && (
            <li>No accessible reports match this name.</li>
          )}
        </ul>
      )}
      {query.data?.nextAfter && (
        <button
          type="button"
          disabled={disabled}
          data-testid="button-wizard-reports-next"
          onClick={() =>
            reports.setSearch({
              search: reports.search?.search ?? '',
              after: query.data!.nextAfter!,
            })
          }
          className="text-xs text-primary underline"
        >
          More reports
        </button>
      )}
      <ReportNotice wizard={wizard} />
    </div>
  );
}

function ReportNotice({ wizard }: Props) {
  const { reports } = wizard.leads;
  if (!reports.chosen) return null;
  return (
    <p
      role="status"
      data-testid="status-wizard-report"
      className="text-xs text-muted-foreground"
    >
      Report: {reports.chosen.name}. Select eligible Leads below. Contacts are
      shown but cannot be selected here; use “Salesforce reports” on an existing
      group sequence to enroll both Leads and Contacts. Selection is a snapshot;
      eligibility is rechecked before enrollment. All returned recipients appear
      in one scrollable list, up to 2,000. Your sequence selection limit still
      applies.
      {reports.complete === false &&
        ' Salesforce returned partial results or more than this view can load. Refine the report; selection is disabled.'}
    </p>
  );
}
