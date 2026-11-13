import { useEffect, useRef, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { Link } from 'wouter';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import {
  getListCompaniesQueryKey,
  useListCompanies,
  type ListCompaniesParams,
  type CompanyPage,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import {
  CompanyCaveat,
  CompanyLinks,
  sinceLabel,
} from '@/components/company-profile';
import { errorText, usePoll, useSession } from '@/lib/glyph';

const PAGE = 50;

function pageMeta(data?: CompanyPage) {
  return { total: data?.total ?? 0, limit: data?.limit || PAGE };
}

export default function CompaniesPage() {
  const { isSignedIn } = useSession();
  const poll = usePoll();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onSearch = (v: string) => {
    setInput(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSearch(v.trim().slice(0, 200));
      setOffset(0);
    }, 300);
  };

  const params: ListCompaniesParams = search ? { offset, search } : { offset };
  const q = useListCompanies(params, {
    query: {
      enabled: isSignedIn,
      refetchInterval: poll,
      queryKey: getListCompaniesQueryKey(params),
      placeholderData: keepPreviousData,
    },
  });
  const data = q.data;
  const { total, limit } = pageMeta(data);

  return (
    <div className="rise space-y-6">
      <SectionHead
        kicker="Grouped by business email domain"
        title="Companies"
        right={
          <span
            className="font-mono text-xs text-muted-foreground"
            data-testid="text-companies-total"
          >
            {data ? `${total} total` : ''}
          </span>
        }
      />
      <CompanyCaveat />
      <div className="border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <Search className="size-4 text-muted-foreground" />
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
        ) : (
          <ul className="divide-y divide-border">
            {data.companies.map((c) => (
              <li
                key={c.domain}
                data-testid={`row-company-${c.domain}`}
                className="grid gap-2 px-4 py-3.5 hover:bg-secondary/40 md:grid-cols-[1fr_auto] md:items-center md:gap-6"
              >
                <div className="min-w-0 space-y-1">
                  <Link
                    href={`/companies/${encodeURIComponent(c.domain)}`}
                    data-testid={`link-company-${c.domain}`}
                    className="font-display block truncate text-lg font-bold leading-tight hover:text-primary"
                  >
                    {c.name}
                  </Link>
                  <div
                    className="font-mono text-[11px] text-primary"
                    data-testid={`text-company-days-${c.domain}`}
                  >
                    {sinceLabel(c.daysSinceLastCommunication)}
                  </div>
                  <CompanyLinks company={c} />
                </div>
                <div className="flex gap-4 font-mono text-[11px] text-muted-foreground md:text-right">
                  <span>{c.domain}</span>
                  <span data-testid={`text-company-contacts-${c.domain}`}>
                    {c.contactCount}{' '}
                    {c.contactCount === 1 ? 'contact' : 'contacts'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && total > 0 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
            <span data-testid="text-companies-range">
              {offset + 1}-{Math.min(offset + data.companies.length, total)} of{' '}
              {total}
            </span>
            <div className="flex gap-1">
              <button
                data-testid="button-companies-prev"
                disabled={offset === 0 || q.isFetching}
                onClick={() => setOffset(Math.max(0, offset - limit))}
                aria-label="Previous page"
                className="rounded-sm border border-border p-1.5 hover:border-foreground/40 disabled:opacity-40"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <button
                data-testid="button-companies-next"
                disabled={offset + limit >= total || q.isFetching}
                onClick={() => setOffset(offset + limit)}
                aria-label="Next page"
                className="rounded-sm border border-border p-1.5 hover:border-foreground/40 disabled:opacity-40"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
