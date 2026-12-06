import { ArrowRight, RefreshCw, Search } from 'lucide-react';
import type { SequenceCreationWizardState } from '@/hooks/use-sequence-creation-wizard';
import { wizardErrorMessage } from '@/hooks/use-individual-draft-csv';
import { LeadOption } from '@/components/sequence-wizard/lead-option';
import { AudienceSource, ReportSearch } from './report-search';
import { AudienceReadiness } from './audience-readiness';
import {
  SalesforceAccess,
  SequenceDetails,
} from '@/components/sequence-wizard/sequence-details';

type Props = { wizard: SequenceCreationWizardState };

function LeadSkeleton() {
  return (
    <div
      className="my-4 space-y-2"
      role="status"
      data-testid="skeleton-salesforce-leads"
    >
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="flex items-center gap-3 border-b border-border py-3"
        >
          <div className="size-4 animate-pulse bg-secondary" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3 w-2/5 animate-pulse bg-secondary" />
            <div className="h-2.5 w-3/5 animate-pulse bg-secondary" />
          </div>
        </div>
      ))}
      <span className="sr-only">Loading Salesforce Leads</span>
    </div>
  );
}

function LeadsError({ wizard }: Props) {
  const { leads } = wizard.leads;
  return (
    <div
      className="my-5 border border-destructive/30 bg-destructive/[0.04] p-4"
      role="alert"
      data-testid="status-leads-error"
    >
      <p className="text-sm font-medium">
        Salesforce results could not be loaded.
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {wizardErrorMessage(leads.error)}
      </p>
      <button
        type="button"
        onClick={() => void leads.refetch()}
        data-testid="button-retry-salesforce-search"
        className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4"
      >
        <RefreshCw className="size-3" /> Retry search
      </button>
    </div>
  );
}

function LeadList({ wizard }: Props) {
  const { leads, selectedIds } = wizard.leads;
  const rows = leads.data?.leads ?? [];
  if (!rows.length)
    return (
      <div
        className="my-5 border border-dashed border-border bg-background px-4 py-7 text-center"
        data-testid="empty-salesforce-leads"
      >
        <p className="text-sm font-medium">
          No Salesforce Leads match this search.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {wizard.leads.source === 'report'
            ? 'This report page has no recipients. Try another report.'
            : 'Try another name, email address or company.'}
        </p>
      </div>
    );
  const full = selectedIds.length >= wizard.maxLeads;
  return (
    <ul
      className="max-h-[27rem] divide-y divide-border overflow-y-auto"
      data-testid="list-salesforce-leads"
    >
      {rows.map((lead) => {
        const checked = selectedIds.includes(lead.id);
        return (
          <LeadOption
            key={lead.id}
            lead={lead}
            checked={checked}
            disabled={
              wizard.busy ||
              !wizard.leads.organizationId ||
              !!lead.disabledReason ||
              (!checked && full)
            }
            onToggle={() => wizard.toggleLead(lead.id)}
          />
        );
      })}
    </ul>
  );
}

function Paging({ wizard }: Props) {
  const { leads, page, setPage, selectedIds } = wizard.leads;
  const disabled = wizard.busy || leads.isFetching;
  const nextAfter = leads.data?.nextAfter;
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <div className="flex gap-2">
        {page.after && (
          <button
            type="button"
            onClick={() => setPage({ search: page.search })}
            disabled={disabled}
            data-testid="button-salesforce-first-page"
            className="border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            First page
          </button>
        )}
        {nextAfter && (
          <button
            type="button"
            onClick={() => setPage({ search: page.search, after: nextAfter })}
            disabled={disabled}
            data-testid="button-salesforce-next-page"
            className="inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Next page <ArrowRight className="size-3" />
          </button>
        )}
      </div>
      <span
        className="text-[11px] text-muted-foreground"
        data-testid="text-selected-across-pages"
      >
        {selectedIds.length} selected across pages
      </span>
    </div>
  );
}

function MirrorNotice({ wizard }: Props) {
  const { leads } = wizard.leads;
  if (leads.data?.source !== 'mirror') return null;
  return (
    <p
      role="status"
      data-testid="status-salesforce-mirror"
      className="mt-3 border border-border bg-muted/30 p-3 text-xs text-muted-foreground"
    >
      Saved Salesforce Leads — searching and paging use no Salesforce API calls.
      Last complete sync:{' '}
      {leads.data.lastCompleteSyncAt
        ? new Date(leads.data.lastCompleteSyncAt).toLocaleString()
        : 'not completed yet'}
      .
      {leads.data.mirrorPartial ? ' The current mirror may be incomplete.' : ''}{' '}
      Changes since sync are not shown. Copy preview and enrollment still
      require fresh Salesforce validation; selecting Leads does not enroll or
      send.
      {leads.data.quotaRetryAt
        ? ` Salesforce API cooldown: next eligible retry ${new Date(leads.data.quotaRetryAt).toLocaleString()}. Recovery is not guaranteed at that time.`
        : ''}
    </p>
  );
}

function LeadResults({ wizard }: Props) {
  const { leads, selectedIds, eligibleOnPage } = wizard.leads;
  const count = leads.data?.leads.length ?? 0;
  const allSelected = eligibleOnPage.every((lead) =>
    selectedIds.includes(lead.id),
  );
  return (
    <>
      <MirrorNotice wizard={wizard} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-y border-border py-2 text-xs">
        <p
          className="text-muted-foreground"
          role="status"
          data-testid="status-salesforce-result-count"
        >
          {count}{' '}
          {wizard.leads.source === 'report'
            ? 'recipients in this report'
            : 'Leads on this page'}
          {leads.data?.nextAfter ? ' · more available' : ''}
        </p>
        <button
          type="button"
          onClick={wizard.selectEligiblePage}
          disabled={
            wizard.busy ||
            !wizard.leads.organizationId ||
            selectedIds.length >= wizard.maxLeads ||
            allSelected
          }
          data-testid="button-select-eligible-page"
          className="font-semibold text-primary underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {wizard.leads.source === 'report'
            ? 'Select eligible Leads'
            : 'Select eligible on page'}
        </button>
      </div>
      <LeadList wizard={wizard} />
      {wizard.leads.source === 'mirror' && <Paging wizard={wizard} />}
      {wizard.leads.source === 'report' && (
        <p
          data-testid="text-selected-across-pages"
          className="mt-3 text-xs text-muted-foreground"
        >
          {selectedIds.length} selected in this report
        </p>
      )}
    </>
  );
}

function LeadsBody({ wizard }: Props) {
  const { admin, leads } = wizard.leads;
  if (!admin) return null;
  if (wizard.leads.source === 'report' && !wizard.leads.reports.chosen)
    return null;
  if (leads.isError) return <LeadsError wizard={wizard} />;
  if (leads.isPending || leads.isFetching) return <LeadSkeleton />;
  if (leads.data) return <LeadResults wizard={wizard} />;
  return (
    <div
      className="my-5 border border-dashed border-border bg-background p-5 text-center"
      data-testid="empty-salesforce-prompt"
    >
      <p className="text-sm font-medium">Search all available Leads</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Results appear 25 per page. Your page selection is retained when you
        continue browsing.
      </p>
    </div>
  );
}

function SearchForm({ wizard }: Props) {
  const { admin, leads, searchText, setSearchText } = wizard.leads;
  return (
    <form onSubmit={wizard.searchLeads} className="flex gap-2">
      <label className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          aria-label="Search Salesforce Leads"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          maxLength={100}
          disabled={wizard.busy || !admin}
          placeholder="Name, email or company"
          data-testid="input-salesforce-search"
          className="h-10 w-full border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        />
      </label>
      <button
        type="submit"
        disabled={wizard.busy || !admin || leads.isFetching}
        data-testid="button-search-salesforce"
        className="inline-flex shrink-0 items-center gap-2 border border-border bg-secondary px-3 text-sm font-semibold text-secondary-foreground transition hover:bg-secondary/70 disabled:opacity-50"
      >
        <Search className="size-3.5" />
        <span className="hidden sm:inline">Search</span>
      </button>
    </form>
  );
}

function SelectLeads({ wizard }: Props) {
  const { selectedIds } = wizard.leads;
  return (
    <section
      className="min-w-0 border border-border bg-card p-4 sm:p-5"
      data-testid="section-select-leads"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Audience
          </p>
          <h2 className="mt-1 font-display text-xl font-bold">
            Select Salesforce Leads
          </h2>
        </div>
        <div
          className="border border-border bg-background px-2.5 py-1 text-xs font-mono"
          data-testid="text-selection-count"
        >
          {selectedIds.length}
          <span className="text-muted-foreground"> / {wizard.maxLeads}</span>
        </div>
      </div>
      <AudienceSource wizard={wizard} />
      {wizard.leads.source === 'report' ? (
        <ReportSearch wizard={wizard} />
      ) : (
        <SearchForm wizard={wizard} />
      )}
      <p
        className="mt-2 text-xs leading-relaxed text-muted-foreground"
        data-testid="text-search-selection-note"
      >
        Searching again clears the current selection. Paging through unchanged
        results keeps selected Leads. Changed report membership clears the
        selection.
      </p>
      <LeadsBody wizard={wizard} />
      {wizard.selectionMessage && (
        <p
          className="mt-3 text-xs text-muted-foreground"
          role="status"
          data-testid="status-selection-cleared"
        >
          {wizard.selectionMessage}
        </p>
      )}
      <AudienceReadiness wizard={wizard} />
      <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-audience-limit"
        >
          Select up to {wizard.maxLeads} eligible Leads for this{' '}
          {wizard.mode === 'group' ? 'shared sequence' : 'individual cohort'}.
        </p>
        <button
          type="button"
          onClick={wizard.continueToCopy}
          disabled={!wizard.audienceReady || wizard.busy}
          aria-describedby={
            !wizard.audienceReady || wizard.busy
              ? 'sequence-audience-readiness'
              : undefined
          }
          data-testid="button-continue-to-copy"
          className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
        >
          Continue to copy <ArrowRight className="size-4" />
        </button>
      </div>
    </section>
  );
}

export function AudienceStep({ wizard }: Props) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <div className="space-y-5">
        <SequenceDetails wizard={wizard} />
        <SalesforceAccess wizard={wizard} />
      </div>
      <SelectLeads wizard={wizard} />
    </div>
  );
}
