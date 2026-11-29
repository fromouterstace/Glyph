import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'wouter';
import { Search } from 'lucide-react';
import {
  getListContactsQueryKey,
  useListContacts,
  type ListContactsParams,
} from '@workspace/api-client-react';
import { Avatar, EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { LabelImportPanel } from '@/components/label-import';
import {
  DirectorySortSelect,
  type DirectorySort,
} from '@/components/directory-sort';
import { sinceLabel } from '@/components/company-profile';
import { errorText } from '@/lib/glyph';
import { useDirectorySearch } from '@/hooks/use-directory-search';
import { DirectoryPagination } from '@/components/directory-pagination';
import { ContactEnrollBar } from '@/components/contact-enroll-bar';
import { MAX_ENROLL } from '@/lib/sequences';

const PAGE = 50;

function contactListParams(
  offset: number,
  search: string,
  sort: DirectorySort,
): ListContactsParams {
  const params: ListContactsParams = { offset };
  if (search) params.search = search;
  if (sort !== 'name') params.sort = sort;
  return params;
}

export default function ContactsPage() {
  return <ContactsDirectory />;
}

function useContactsDirectory() {
  const { input, search, offset, setOffset, onSearch } = useDirectorySearch();
  const [sort, setSort] = useState<DirectorySort>('name');
  // Selection lives above the page query so it survives paging and search.
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) =>
    setSelected((cur) =>
      cur.includes(id)
        ? cur.filter((x) => x !== id)
        : cur.length >= MAX_ENROLL
          ? cur
          : [...cur, id],
    );

  const params = contactListParams(offset, search, sort);
  const q = useListContacts(params, {
    query: {
      queryKey: getListContactsQueryKey(params),
      placeholderData: keepPreviousData,
    },
  });
  const data = q.data;
  const total = data?.total ?? 0;
  const limit = data?.limit || PAGE;
  return {
    input,
    search,
    offset,
    setOffset,
    onSearch,
    sort,
    setSort,
    selected,
    setSelected,
    toggle,
    q,
    data,
    total,
    limit,
  };
}

export function ContactsDirectory({
  sequenceId,
}: { sequenceId?: string } = {}) {
  const {
    input,
    search,
    offset,
    setOffset,
    onSearch,
    sort,
    setSort,
    selected,
    setSelected,
    toggle,
    q,
    data,
    total,
    limit,
  } = useContactsDirectory();
  return (
    <div className="rise space-y-6">
      {sequenceId ? (
        <p className="text-xs text-muted-foreground">
          Search your contacts, including individually added and imported leads.
          Select up to 50 people, then enroll to authorize automatic emails.
        </p>
      ) : (
        <>
          <SectionHead
            kicker="Imported from your Gmail label"
            title="Contacts"
            right={
              <span
                className="font-mono text-xs text-muted-foreground"
                data-testid="text-contacts-total"
              >
                {data ? `${total} total` : ''}
              </span>
            }
          />
          <LabelImportPanel />
        </>
      )}

      <div className="border border-border bg-card">
        <div className="flex flex-col gap-2 border-b border-border px-3 py-2.5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              type="search"
              value={input}
              maxLength={200}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Search name, email, or domain"
              data-testid="input-contact-search"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {q.isFetching && !q.isLoading && (
              <span className="font-mono text-[10px] uppercase text-muted-foreground">
                loading
              </span>
            )}
          </div>
          <DirectorySortSelect
            scope="contacts"
            value={sort}
            onChange={(value) => {
              setSort(value);
              setOffset(0);
            }}
          />
        </div>

        <ContactEnrollBar
          selected={selected}
          onClear={() => setSelected([])}
          targetSequenceId={sequenceId}
        />
        {q.isLoading ? (
          <ul className="divide-y divide-border" data-testid="state-loading">
            {Array.from({ length: 8 }).map((_, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="size-8 animate-pulse rounded-sm bg-muted" />
                <span className="h-3 w-40 animate-pulse rounded-sm bg-muted" />
                <span className="ml-auto h-3 w-24 animate-pulse rounded-sm bg-muted" />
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
        ) : !data.contacts.length ? (
          <ContactsEmpty search={search} onSearch={onSearch} />
        ) : (
          <>
            <div className="hidden grid-cols-[2rem_1fr] border-b border-border md:grid">
              <span />
              <div className="grid grid-cols-[1.4fr_1.6fr_1fr_0.8fr] gap-4 px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                <span>Name</span>
                <span>Email</span>
                <span>Domain</span>
                <span className="text-right">Last touch</span>
              </div>
            </div>
            <ul className="divide-y divide-border">
              {data.contacts.map((c) => {
                const name = `${c.firstName} ${c.lastName}`.trim();
                return (
                  <li
                    key={c.id}
                    data-testid={`row-contact-${c.id}`}
                    className="grid grid-cols-[2rem_1fr] items-center"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(c.id)}
                      disabled={
                        c.canEdit === false ||
                        (!selected.includes(c.id) &&
                          selected.length >= MAX_ENROLL)
                      }
                      onChange={() => toggle(c.id)}
                      aria-label={`Select ${name || c.email}`}
                      data-testid={`checkbox-contact-${c.id}`}
                      className="ml-3 size-4 accent-[hsl(var(--primary))]"
                    />
                    <Link
                      href={`/contacts/${c.id}`}
                      data-testid={`link-contact-${c.id}`}
                      aria-label={`Open ${name || c.email}`}
                      className="grid outline-none hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring grid-cols-[auto_1fr] items-center gap-x-3 gap-y-0.5 px-4 py-3 md:grid-cols-[1.4fr_1.6fr_1fr_0.8fr] md:gap-4"
                    >
                      <div className="row-span-2 flex min-w-0 items-center gap-3 md:row-span-1">
                        <Avatar name={name} email={c.email} />
                        <span className="hidden truncate text-sm font-medium md:inline">
                          {name || '—'}
                        </span>
                      </div>
                      <span className="truncate text-sm font-medium md:hidden">
                        {name || c.email}
                      </span>
                      <span className="truncate text-xs text-muted-foreground md:text-sm md:text-foreground/80">
                        {c.email}
                        {c.canEdit === false && (
                          <span className="ml-2 text-[10px]">
                            Shared · view only
                          </span>
                        )}
                      </span>
                      <span className="hidden font-mono text-xs text-muted-foreground md:inline">
                        {c.emailSuffix}
                      </span>
                      <span className="hidden text-right font-mono text-[11px] text-muted-foreground md:inline">
                        {sinceLabel(c.daysSinceLastCommunication ?? null)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {data && total > 0 && (
          <DirectoryPagination
            scope="contacts"
            offset={offset}
            limit={limit}
            total={total}
            shown={data.contacts.length}
            busy={q.isFetching}
            onOffset={setOffset}
          />
        )}
      </div>
    </div>
  );
}

function ContactsEmpty({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (value: string) => void;
}) {
  return (
    <EmptyState
      title={search ? 'No matches' : 'No contacts yet'}
      body={
        search
          ? `Nothing matches "${search}". Try a shorter name or a domain.`
          : 'Contacts appear here after Glyph imports messages from your Gmail label.'
      }
      action={
        search ? (
          <button
            data-testid="button-clear-search"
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
