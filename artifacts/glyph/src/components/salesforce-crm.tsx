import { useState, type ReactNode } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import {
  getListSalesforceCrmRecordsQueryKey,
  useListSalesforceCrmRecords,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { DirectoryPagination } from '@/components/directory-pagination';
import { DirectoryLoadingSkeleton } from '@/components/directory-loading-skeleton';
import { SalesforceSyncStatus } from '@/components/salesforce-sync-status';
import {
  SalesforceDetail,
  SalesforceRow,
} from '@/components/salesforce-crm-record';
import { useDirectorySearch } from '@/hooks/use-directory-search';
import { errorText, usePoll } from '@/lib/glyph';
import type { CrmSection } from '@/lib/crm';
import type { CrmSource } from '@/lib/salesforce-crm';
import { sfParams } from '@/lib/salesforce-crm';

const TITLES: Record<CrmSection, string> = {
  leads: 'Leads',
  opportunities: 'Opportunities',
};

export function SourceSwitch({
  source,
  onSource,
}: {
  source: CrmSource;
  onSource: (s: CrmSource) => void;
}) {
  const opts: [CrmSource, string][] = [
    ['salesforce', 'Salesforce'],
    ['glyph', 'Glyph'],
  ];
  return (
    <div
      role="tablist"
      aria-label="Record source"
      className="inline-flex border border-border bg-card p-0.5 font-mono text-[11px]"
    >
      {opts.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={source === id}
          data-testid={`tab-source-${id}`}
          onClick={() => onSource(id)}
          className={`rounded-sm px-2.5 py-1 uppercase tracking-wider ${source === id ? 'bg-sidebar text-sidebar-accent-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function SfEmpty({
  section,
  filtered,
  syncing,
}: {
  section: CrmSection;
  filtered: boolean;
  syncing: boolean;
}) {
  const noun = TITLES[section].toLowerCase();
  if (filtered)
    return (
      <EmptyState
        title="No matches"
        body="Nothing in the synced Salesforce directory matches this search or stage."
      />
    );
  if (syncing)
    return (
      <EmptyState
        title="First records still on their way"
        body="Glyph is mirroring Salesforce now. Records appear here as each batch lands."
      />
    );
  return (
    <EmptyState
      title={`No Salesforce ${noun}`}
      body={`The mirror holds no Salesforce ${noun} yet. Glyph-native records are under the Glyph tab.`}
    />
  );
}

const isBusy = (phase?: string) => phase === 'queued' || phase === 'syncing';

function useSalesforceDirectory(section: CrmSection) {
  const { input, search, offset, setOffset, onSearch } = useDirectorySearch();
  const [stage, setStage] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const poll = usePoll();
  const p = sfParams(section, offset, search, stage);
  const q = useListSalesforceCrmRecords(p, {
    query: {
      queryKey: getListSalesforceCrmRecordsQueryKey(p),
      placeholderData: keepPreviousData,
      refetchInterval: (query) => {
        return poll && isBusy(query.state.data?.sync.phase) ? 5_000 : poll;
      },
    },
  });
  const data = q.data;
  const current = pickedId
    ? (data?.items.find((r) => r.id === pickedId) ?? null)
    : null;
  const stages = data?.stages ?? [];
  const stageOptions =
    stage && !stages.includes(stage) ? [stage, ...stages] : stages;
  const filtered = !!(search || stage);
  const syncing = isBusy(data?.sync.phase);
  return {
    input,
    search,
    offset,
    setOffset,
    onSearch,
    stage,
    setStage,
    setPickedId,
    q,
    data,
    current,
    stageOptions,
    filtered,
    syncing,
  };
}

export function SalesforceDirectory({
  section,
  sourceSwitch,
}: {
  section: CrmSection;
  sourceSwitch: ReactNode;
}) {
  const {
    input,
    setOffset,
    onSearch,
    stage,
    setStage,
    setPickedId,
    q,
    data,
    current,
    stageOptions,
    filtered,
    syncing,
  } = useSalesforceDirectory(section);
  let body;
  if (q.isLoading) {
    body = <DirectoryLoadingSkeleton />;
  } else if (!data) {
    body = (
      <div className="p-5">
        <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
      </div>
    );
  } else if (!data.items.length) {
    body = (
      <SfEmpty section={section} filtered={filtered} syncing={!!syncing} />
    );
  } else {
    body = (
      <>
        <ul className="divide-y divide-border">
          {data.items.map((r) => (
            <SalesforceRow
              key={r.id}
              r={r}
              active={current?.id === r.id}
              onPick={() => setPickedId(r.id)}
            />
          ))}
        </ul>
        <DirectoryPagination
          scope={section}
          offset={data.offset}
          limit={data.limit || 50}
          total={data.total}
          shown={data.items.length}
          busy={q.isFetching}
          onOffset={(o) => {
            setPickedId(null);
            setOffset(o);
          }}
        />
      </>
    );
  }

  return (
    <div className="rise space-y-5">
      <SectionHead
        kicker="Salesforce pipeline · read-only"
        title={TITLES[section]}
        right={
          <div className="flex items-center gap-3">
            <span
              className="font-mono text-xs text-muted-foreground"
              data-testid="text-sf-total"
            >
              {data
                ? `${data.total.toLocaleString('en-US')} in Salesforce`
                : ''}
            </span>
            {sourceSwitch}
          </div>
        }
      />
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 border border-border bg-card">
          {data && <SalesforceSyncStatus sync={data.sync} />}
          {q.isError && data && (
            <p
              role="alert"
              className="border-b border-border px-4 py-2 text-xs text-destructive"
              data-testid="text-sf-fetch-error"
            >
              Couldn't refresh: {errorText(q.error)} Showing the last loaded
              page.{' '}
              <button
                type="button"
                className="underline"
                onClick={() => void q.refetch()}
              >
                Retry
              </button>
            </p>
          )}
          <div className="flex flex-col gap-2 border-b border-border px-3 py-2.5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input
                type="search"
                value={input}
                maxLength={200}
                aria-label="Search Salesforce records"
                onChange={(e) => {
                  setPickedId(null);
                  onSearch(e.target.value);
                }}
                placeholder="Search name, email, company, or account"
                data-testid="input-sf-search"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <select
              aria-label="Filter by Salesforce stage"
              data-testid="select-sf-stage"
              value={stage}
              onChange={(e) => {
                setStage(e.target.value);
                setOffset(0);
                setPickedId(null);
              }}
              className="rounded-sm border border-input bg-background px-2 py-1 text-xs"
            >
              <option value="">All Salesforce stages</option>
              {stageOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          {body}
        </div>
        <div className="space-y-4">
          {current ? (
            <SalesforceDetail r={current} onClose={() => setPickedId(null)} />
          ) : (
            <p className="border border-dashed border-border p-4 text-xs text-muted-foreground">
              Select a record to see its Salesforce details. Salesforce stage is
              Salesforce's own field and is separate from Glyph funnel stages.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
