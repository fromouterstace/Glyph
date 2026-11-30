import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetSystemAccess,
  getGetSystemAccessQueryKey,
  useListSalesforceLeads,
  getListSalesforceLeadsQueryKey,
  useEnrollSalesforceLeads,
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListContactsQueryKey,
  type SalesforceLead,
  type SalesforceLeadPage,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import {
  PUBLISHED_GLYPH_ORIGIN,
  validTrackingOrigin,
} from '@/lib/tracking-origin';
import { SalesforceCopyPreviewPage } from '@/components/salesforce-copy-preview';

export function SalesforceSequencePicker({
  sequenceId,
}: {
  sequenceId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="mb-4 border border-border p-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-semibold">
        Add Salesforce leads
      </summary>
      {open && <SalesforceLeadPicker sequenceId={sequenceId} />}
    </details>
  );
}
export function SalesforceLeadPicker({ sequenceId }: { sequenceId: string }) {
  const { user } = useUser();
  return user ? (
    <LeadPicker
      key={`${user.id}/${sequenceId}`}
      userId={user.id}
      sequenceId={sequenceId}
    />
  ) : null;
}
function useLeadPicker({
  userId,
  sequenceId,
}: {
  userId: string;
  sequenceId: string;
}) {
  const cache = useQueryClient();
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<{ search: string; after?: string }>({
    search: '',
  });
  const [selection, setSelection] = useState({
    scope: '',
    ids: [] as string[],
    confirmed: false,
  });
  const [message, setMessage] = useState<string | null>(null);
  const access = useGetSystemAccess({
    query: {
      queryKey: [...getGetSystemAccessQueryKey(), userId],
      retry: false,
    },
  });
  const admin =
    !!access.data?.isSystemAdmin && !access.isPending && !access.isError;
  const leads = useListSalesforceLeads(page, {
    query: {
      queryKey: [...getListSalesforceLeadsQueryKey(page), userId],
      enabled: admin,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const enroll = useEnrollSalesforceLeads();
  const scope = leads.data?.organizationId ?? '';
  const lastOrganization = useRef(scope);
  useEffect(() => {
    if (scope && lastOrganization.current !== scope) {
      lastOrganization.current = scope;
      setSelection({ scope, ids: [], confirmed: false });
      setMessage(null);
    }
  }, [scope]);
  const selected = selection.scope === scope ? selection.ids : [];
  const confirmed = selection.scope === scope && selection.confirmed;
  const busy = enroll.isPending;
  const origin = globalThis.location?.origin ?? '';
  const preview = !validTrackingOrigin(origin, origin);
  const unavailable = leads.isError || leads.isFetching || !leads.data;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      preview ||
      !admin ||
      !scope ||
      !selected.length ||
      !confirmed ||
      unavailable ||
      busy
    )
      return;
    setMessage(null);
    enroll.mutate(
      {
        data: {
          sequenceId,
          organizationId: scope,
          leadIds: selected,
          permissionConfirmed: true,
        },
      },
      {
        onSuccess: (result) => {
          setMessage(
            `Imported ${result.imported} new contacts. Enrolled ${result.enrolled}; skipped ${result.skipped} duplicates.`,
          );
          setSelection({ scope, ids: [], confirmed: false });
          void cache.invalidateQueries({
            queryKey: getGetSequenceQueryKey(sequenceId),
          });
          void cache.invalidateQueries({
            queryKey: getGetSequenceAnalyticsQueryKey(sequenceId),
          });
          void cache.invalidateQueries({ queryKey: getListContactsQueryKey() });
        },
      },
    );
  }
  function find(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // A clicked submit button loses focus when the fetch disables it.
    // Return focus before that render so subsequent keystrokes remain usable.
    searchInput.current?.focus({ preventScroll: true });
    setPage({ search: search.trim() });
    setSelection({ scope: '', ids: [], confirmed: false });
    setMessage(null);
    enroll.reset();
  }
  return {
    access,
    admin,
    searchInput,
    search,
    setSearch,
    page,
    setPage,
    selection,
    setSelection,
    message,
    leads,
    enroll,
    scope,
    selected,
    confirmed,
    busy,
    preview,
    unavailable,
    submit,
    find,
  };
}

function LeadPicker(props: { userId: string; sequenceId: string }) {
  const { sequenceId } = props;
  const {
    access,
    admin,
    searchInput,
    search,
    setSearch,
    page,
    setPage,
    setSelection,
    message,
    leads,
    enroll,
    scope,
    selected,
    confirmed,
    busy,
    preview,
    unavailable,
    submit,
    find,
  } = useLeadPicker(props);
  if (!admin)
    return (
      <div className="mt-3 text-sm">
        <p role={access.isError ? 'alert' : 'status'}>
          {access.isPending
            ? 'Checking administrator access…'
            : access.isError
              ? 'Could not check administrator access.'
              : 'A Glyph administrator is required to use the shared Salesforce connection.'}
        </p>
        {access.isError && (
          <button
            type="button"
            onClick={() => {
              void access.refetch();
            }}
          >
            Retry administrator check
          </button>
        )}
      </div>
    );
  return (
    <div
      className="mt-3 space-y-3 text-sm"
      data-testid="salesforce-lead-picker"
    >
      <p>
        Browse the native Salesforce connection. Only selected leads are
        imported; existing Glyph contact details are never overwritten. Imported
        contacts are visible to all signed-in Glyph users.
      </p>
      <p className="text-xs text-muted-foreground">
        Enrollment starts automatic emails from your connected Gmail, at least
        one minute later, and stops on detected replies. Only published Glyph
        can enroll; Preview supports browsing. Converted, opted-out or invalid
        leads cannot be enrolled. Eligibility is checked at enrollment, not
        continuously synced. Salesforce is read-only here.
      </p>
      <form onSubmit={find} className="flex gap-2">
        <input
          ref={searchInput}
          aria-label="Search Salesforce leads"
          aria-describedby="salesforce-search-scope"
          maxLength={100}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={busy}
          className="min-w-0 flex-1 border border-input bg-background px-2 py-1"
          placeholder="Search all leads by name, email or company"
        />
        <button
          type="submit"
          disabled={busy || leads.isFetching}
          className="border border-border px-3"
        >
          Search Salesforce
        </button>
      </form>
      <p id="salesforce-search-scope" className="text-xs text-muted-foreground">
        Search all unconverted Leads your Salesforce connection can access, not
        just the leads on this page. Results appear 25 per page; use Next page
        to keep browsing.
      </p>
      <SearchResults
        query={leads}
        selected={selected}
        busy={busy}
        after={page.after}
        onPage={(after) => setPage({ search: page.search, after })}
        toggle={(id) =>
          setSelection({
            scope,
            confirmed: false,
            ids: selected.includes(id)
              ? selected.filter((value) => value !== id)
              : [...selected, id],
          })
        }
        selectAll={(ids) =>
          setSelection({
            scope,
            confirmed: false,
            ids: [...new Set([...selected, ...ids])].slice(0, 50),
          })
        }
        clear={() => setSelection({ scope, confirmed: false, ids: [] })}
      />
      <SelectionForm
        count={selected.length}
        confirmed={confirmed}
        busy={busy}
        unavailable={unavailable}
        preview={preview}
        submit={submit}
        confirm={(value) =>
          setSelection({ scope, ids: selected, confirmed: value })
        }
      />
      {enroll.isError && (
        <p role="alert">
          {errorText(enroll.error)} Refresh sequence history before retrying if
          the result is uncertain.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <SalesforceCopyPreviewPage
        pageKey={JSON.stringify(page)}
        sequenceId={sequenceId}
        data={leads.data}
        busy={busy}
        unavailable={unavailable}
      />
    </div>
  );
}
function SearchResults({
  query,
  selected,
  busy,
  after,
  onPage,
  toggle,
  selectAll,
  clear,
}: {
  query: {
    data?: SalesforceLeadPage;
    isPending: boolean;
    isFetching: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  selected: string[];
  busy: boolean;
  after?: string;
  onPage: (after?: string) => void;
  toggle: (id: string) => void;
  selectAll: (ids: string[]) => void;
  clear: () => void;
}) {
  const pagingDisabled = busy || query.isFetching;
  const nextDisabled = pagingDisabled || query.isError;
  return (
    <>
      {query.isPending && <p role="status">Loading Salesforce leads…</p>}
      {query.isError && (
        <div role="alert">
          {errorText(query.error)}{' '}
          <button
            type="button"
            onClick={() => {
              void query.refetch();
            }}
          >
            Retry Salesforce search
          </button>
        </div>
      )}
      {!query.isError && query.data && (
        <>
          <p role="status" className="text-xs text-muted-foreground">
            Showing {query.data.leads.length} leads on this page.
            {query.data.nextAfter &&
              ' More results are available on the next page.'}
          </p>
          <LeadSelectionActions
            leads={query.data.leads}
            selected={selected}
            disabled={pagingDisabled}
            selectAll={selectAll}
            clear={clear}
          />
          <LeadRows
            leads={query.data.leads}
            selected={selected}
            busy={pagingDisabled}
            toggle={toggle}
          />
        </>
      )}
      <div className="flex gap-3">
        {after && (
          <button
            type="button"
            disabled={pagingDisabled}
            onClick={() => onPage()}
          >
            First page
          </button>
        )}
        {query.data?.nextAfter && (
          <button
            type="button"
            disabled={nextDisabled}
            onClick={() => onPage(query.data!.nextAfter!)}
          >
            Next page
          </button>
        )}
      </div>
    </>
  );
}
function LeadSelectionActions({
  leads,
  selected,
  disabled,
  selectAll,
  clear,
}: {
  leads: SalesforceLead[];
  selected: string[];
  disabled: boolean;
  selectAll: (ids: string[]) => void;
  clear: () => void;
}) {
  const eligible = leads.filter((lead) => !lead.disabledReason);
  const remaining = eligible.filter((lead) => !selected.includes(lead.id));
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="border border-border px-3 py-1 disabled:opacity-40"
        disabled={disabled || selected.length >= 50 || !remaining.length}
        onClick={() => selectAll(eligible.map((lead) => lead.id))}
      >
        Select all eligible leads on this page
      </button>
      <button
        type="button"
        className="underline disabled:opacity-40"
        disabled={disabled || !selected.length}
        onClick={clear}
      >
        Clear selection
      </button>
      <p className="text-xs text-muted-foreground">
        Select all adds this page only, up to 50 total. Existing selections on
        other pages are kept. Unavailable leads are excluded.
      </p>
    </div>
  );
}
function SelectionForm({
  count,
  confirmed,
  busy,
  unavailable,
  preview,
  submit,
  confirm,
}: {
  count: number;
  confirmed: boolean;
  busy: boolean;
  unavailable: boolean;
  preview: boolean;
  submit: (event: FormEvent) => void;
  confirm: (value: boolean) => void;
}) {
  return (
    <form onSubmit={submit} className="space-y-2">
      <p aria-live="polite">
        {count}/50 Salesforce leads selected for this enrollment batch
      </p>
      <p className="text-xs text-muted-foreground">
        The 50-lead limit applies to enrollment only, not search. You can select
        leads across result pages and enroll additional batches afterward.
      </p>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy || !count}
          onChange={(event) => confirm(event.target.checked)}
        />
        I have permission to email these leads automatically and share their
        imported contact details in Glyph.
      </label>
      <button
        type="submit"
        disabled={busy || !confirmed || !count || unavailable || preview}
        aria-describedby={preview ? 'salesforce-enrollment-preview' : undefined}
        className="rounded-sm bg-primary px-3 py-2 text-primary-foreground disabled:opacity-40"
      >
        {busy ? 'Importing and enrolling…' : 'Import and enroll selected leads'}
      </button>
      {preview && (
        <div
          id="salesforce-enrollment-preview"
          role="status"
          className="border border-primary/30 bg-primary/[0.06] p-3"
        >
          <p className="font-semibold">
            Not enrolled: automatic enrollment is unavailable in Preview.
          </p>
          <p>
            Enrollment schedules real emails. Open the published app, choose an
            active sequence you own, select the leads and confirm permission
            there. Preview sequences and selections do not transfer
            automatically.
          </p>
          <a
            href={`${PUBLISHED_GLYPH_ORIGIN}/sequences`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-primary underline"
          >
            Open published Glyph sequences
          </a>
        </div>
      )}
    </form>
  );
}
function LeadRows({
  leads,
  selected,
  busy,
  toggle,
}: {
  leads: SalesforceLead[];
  selected: string[];
  busy: boolean;
  toggle: (id: string) => void;
}) {
  if (!leads.length) return <p>No Salesforce leads match this search.</p>;
  return (
    <ul className="max-h-80 divide-y divide-border overflow-auto border border-border">
      {leads.map((lead) => (
        <li key={lead.id} className="p-2">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              aria-label={`Select ${lead.email || lead.lastName}`}
              checked={selected.includes(lead.id)}
              disabled={
                busy ||
                !!lead.disabledReason ||
                (!selected.includes(lead.id) && selected.length >= 50)
              }
              onChange={() => toggle(lead.id)}
            />
            <span>
              <strong>
                {[lead.firstName, lead.lastName].filter(Boolean).join(' ')}
              </strong>{' '}
              · {lead.email || 'No email'}
              <br />
              {lead.company}
              {lead.disabledReason && (
                <span className="block text-destructive">
                  {lead.disabledReason}
                </span>
              )}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
