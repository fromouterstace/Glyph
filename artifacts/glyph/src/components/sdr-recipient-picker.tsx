import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import {
  getListContactsQueryKey,
  useListContacts,
  type Contact,
} from '@workspace/api-client-react';
import { OffsetPager } from '@/components/contact-profile';
import { KICKER } from '@/components/sdr-outreach-bits';
import { errorText, useSession } from '@/lib/glyph';
import { MAX_RECIPIENTS } from '@/lib/sdr-outreach';

export type KnownContacts = Map<string, { name: string; email: string }>;

function label(c: Pick<Contact, 'firstName' | 'lastName' | 'email'>) {
  return `${c.firstName} ${c.lastName}`.trim() || c.email;
}

function Selected({
  ids,
  known,
  locked,
  onRemove,
}: {
  ids: string[];
  known: KnownContacts;
  locked: boolean;
  onRemove: (id: string) => void;
}) {
  if (!ids.length)
    return (
      <p
        className="text-xs text-muted-foreground"
        data-testid="text-no-recipients"
      >
        No recipients selected. Choose from your contacts below.
      </p>
    );
  return (
    <ul
      className="flex flex-wrap gap-1.5"
      data-testid="list-selected-recipients"
    >
      {ids.map((id) => {
        const k = known.get(id);
        return (
          <li
            key={id}
            className="inline-flex items-center gap-1 rounded-sm border border-border bg-secondary/60 px-1.5 py-0.5 text-xs"
            data-testid={`chip-recipient-${id}`}
          >
            <span className="max-w-[14rem] truncate">
              {k ? `${k.name} <${k.email}>` : `Contact ${id.slice(0, 8)}`}
            </span>
            {!locked && (
              <button
                aria-label="Remove recipient"
                data-testid={`button-remove-recipient-${id}`}
                onClick={() => onRemove(id)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Recipients are always existing owner contacts picked from the directory. */
export function SdrRecipientPicker({
  ids,
  locked,
  domain,
  known,
  onChange,
}: {
  ids: string[];
  locked: boolean;
  domain: string;
  known: KnownContacts;
  onChange: (ids: string[]) => void;
}) {
  const { canRequest } = useSession();
  const [search, setSearch] = useState(domain);
  const [offset, setOffset] = useState(0);
  const params = { search: search.trim() || undefined, offset };
  const q = useListContacts(params, {
    query: {
      enabled: canRequest && !locked,
      queryKey: getListContactsQueryKey(params),
      placeholderData: keepPreviousData,
    },
  });
  const [picked, setPicked] = useState<KnownContacts>(() => new Map());
  const page = q.data?.contacts ?? [];
  const names: KnownContacts = new Map([
    ...known,
    ...picked,
    ...page.map((c) => [c.id, { name: label(c), email: c.email }] as const),
  ]);
  const set = new Set(ids);
  const toggle = (id: string) => {
    const c = page.find((x) => x.id === id);
    if (c)
      setPicked((m) => new Map(m).set(id, { name: label(c), email: c.email }));
    onChange(set.has(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  };
  return (
    <div className="space-y-2 px-4 py-3" data-testid="panel-recipients">
      <div className="flex items-baseline justify-between">
        <span className={KICKER}>Recipients</span>
        <span
          className="font-mono text-[11px] text-muted-foreground"
          data-testid="text-recipient-count"
        >
          {ids.length} / {MAX_RECIPIENTS}
        </span>
      </div>
      <Selected ids={ids} known={names} locked={locked} onRemove={toggle} />
      {!locked && (
        <div className="border border-border">
          <label className="flex items-center gap-2 border-b border-border px-2 py-1.5">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search contacts"
              data-testid="input-recipient-search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search your contacts"
              className="w-full bg-transparent text-sm outline-none"
            />
          </label>
          {q.isError && (
            <p role="alert" className="px-3 py-2 text-xs text-destructive">
              {errorText(q.error)}
            </p>
          )}
          <ul className="max-h-56 divide-y divide-border overflow-auto">
            {page.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary/50">
                  <input
                    type="checkbox"
                    data-testid={`checkbox-recipient-${c.id}`}
                    checked={set.has(c.id)}
                    disabled={!set.has(c.id) && ids.length >= MAX_RECIPIENTS}
                    onChange={() => toggle(c.id)}
                    className="accent-[hsl(var(--primary))]"
                  />
                  <span className="min-w-0 truncate">{label(c)}</span>
                  <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground">
                    {c.email}
                  </span>
                </label>
              </li>
            ))}
            {q.data && !page.length && (
              <li className="px-3 py-2 text-xs text-muted-foreground">
                No matching contacts.
              </li>
            )}
          </ul>
          {q.data && (
            <OffsetPager
              scope="recipients"
              offset={q.data.offset}
              limit={q.data.limit}
              total={q.data.total}
              shown={q.data.contacts.length}
              busy={q.isFetching}
              onOffset={setOffset}
            />
          )}
        </div>
      )}
    </div>
  );
}
