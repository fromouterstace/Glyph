import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'wouter';
import { Search } from 'lucide-react';
import {
  getListCompaniesQueryKey,
  useListCompanies,
  type ListCompaniesParams,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import {
  CompanyCaveat,
  CompanyLinks,
  sinceLabel,
} from '@/components/company-profile';
import { ArchiveOldCompaniesButton } from '@/components/company-archive-dialog';
import { errorText, usePoll, useSession } from '@/lib/glyph';
import { useDirectorySearch } from '@/hooks/use-directory-search';
import { DirectoryPagination } from '@/components/directory-pagination';
import {
  DirectorySortSelect,
  type DirectorySort,
} from '@/components/directory-sort';

const PAGE = 50;

function companyListParams(
  offset: number,
  search: string,
  sort: DirectorySort,
): ListCompaniesParams {
  const params: ListCompaniesParams = { offset };
  if (search) params.search = search;
  if (sort !== 'name') params.sort = sort;
  return params;
}

function useCompaniesDirectory() {
  const { isSignedIn } = useSession();
  const poll = usePoll();
  const { input, search, offset, setOffset, onSearch } = useDirectorySearch();
  const [sort, setSort] = useState<DirectorySort>('name');

  const params = companyListParams(offset, search, sort);
  const q = useListCompanies(params, {
    query: {
      enabled: isSignedIn,
      refetchInterval: poll,
      queryKey: getListCompaniesQueryKey(params),
      placeholderData: keepPreviousData,
    },
  });
  const data = q.data;
  const total = data?.total ?? 0;
  const limit = data?.limit || PAGE;
  return {
    isSignedIn,
    canArchive: isSignedIn && Boolean(data) && total > 0,
    input,
    search,
    offset,
    setOffset,
    onSearch,
    sort,
    setSort,
    q,
    data,
    total,
    limit,
  };
}

function CompaniesHeaderRight({
  canArchive,
  total,
  hasData,
  onArchived,
}: {
  canArchive: boolean;
  total: number;
  hasData: boolean;
  onArchived: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {canArchive && <ArchiveOldCompaniesButton onArchived={onArchived} />}
      <span
        className="font-mono text-xs text-muted-foreground"
        data-testid="text-companies-total"
      >
        {hasData ? `${total} total` : ''}
      </span>
    </div>
  );
}

export default function CompaniesPage() {
  const {
    isSignedIn,
    canArchive,
    input,
    search,
    offset,
    setOffset,
    onSearch,
    sort,
    setSort,
    q,
    data,
    total,
    limit,
  } = useCompaniesDirectory();

  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Synced Salesforce companies and business contacts"
        title="Companies"
        right={
          <CompaniesHeaderRight
            canArchive={canArchive}
            total={total}
            hasData={Boolean(data)}
            onArchived={() => setOffset(0)}
          />
        }
      />
      <CompanyCaveat />
      <div className="border border-border bg-card">
        <div className="flex flex-col gap-2 border-b border-border px-3 py-2.5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              type="search"
              value={input}
              maxLength={200}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Search company name or domain"
              data-testid="input-company-search"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {q.isFetching && !q.isLoading && (
              <span className="font-mono text-[10px] uppercase text-muted-foreground">
                loading
              </span>
            )}
          </div>
          <DirectorySortSelect
            scope="companies"
            value={sort}
            onChange={(value) => {
              setSort(value);
              setOffset(0);
            }}
          />
        </div>
        {q.isLoading || (!isSignedIn && !data) ? (
          <ul className="divide-y divide-border" data-testid="state-loading">
            {Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-4">
                <span className="h-4 w-44 animate-pulse rounded-sm bg-muted" />
                <span className="ml-auto h-3 w-20 animate-pulse rounded-sm bg-muted" />
              </li>
            ))}
          </ul>
        ) : q.isError || !data ? (
          <div className="p-5">
            <ErrorState
              error={errorText(q.error)}
              onRetry={() => q.refetch()}
            />
          </div>
        ) : !data.companies.length ? (
          <CompaniesEmpty search={search} onSearch={onSearch} />
        ) : (
          <ul className="divide-y divide-border">
            {data.companies.map((c) => (
              <li
                key={c.id}
                data-testid={`row-company-${c.id}`}
                className="grid gap-2 px-4 py-3.5 hover:bg-secondary/40 md:grid-cols-[1fr_auto] md:items-center md:gap-6"
              >
                <div className="min-w-0 space-y-1">
                  <Link
                    href={`/companies/${encodeURIComponent(c.id)}`}
                    data-testid={`link-company-${c.id}`}
                    className="font-display block truncate text-lg font-bold leading-tight hover:text-primary"
                  >
                    {c.name}
                  </Link>
                  <div
                    className="font-mono text-[11px] text-primary"
                    data-testid={`text-company-days-${c.id}`}
                  >
                    {sinceLabel(c.daysSinceLastCommunication)}
                  </div>
                  <CompanyLinks company={c} />
                </div>
                <div className="flex gap-4 font-mono text-[11px] text-muted-foreground md:text-right">
                  <span>{c.domain ?? 'Salesforce company'}</span>
                  <span data-testid={`text-company-contacts-${c.id}`}>
                    {c.contactCount}{' '}
                    {c.contactCount === 1 ? 'contact' : 'contacts'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && total > 0 && (
          <DirectoryPagination
            scope="companies"
            offset={offset}
            limit={limit}
            total={total}
            shown={data.companies.length}
            busy={q.isFetching}
            onOffset={setOffset}
          />
        )}
      </div>
    </div>
  );
}

function CompaniesEmpty({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (value: string) => void;
}) {
  return (
    <EmptyState
      title={search ? 'No matches' : 'No companies yet'}
      body={
        search
          ? `No company matches "${search}".`
          : 'Companies appear once you have contacts at business domains. Public mailbox providers such as Gmail or Outlook are not grouped.'
      }
      action={
        search ? (
          <button
            data-testid="button-clear-company-search"
            onClick={() => onSearch('')}
            className="rounded-sm border border-border px-3 py-1.5 text-xs font-medium"
          >
            Clear search
          </button>
        ) : undefined
      }
    />
  );
}
