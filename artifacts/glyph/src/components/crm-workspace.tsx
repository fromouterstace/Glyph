import { useState, type ReactNode } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import {
  getListCrmRecordsQueryKey,
  useListCrmRecords,
  type CrmRecord,
  type CrmStage,
  type ListCrmRecordsParams,
} from '@workspace/api-client-react';
import { Caveat, EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { DirectoryPagination } from '@/components/directory-pagination';
import { DirectoryLoadingSkeleton } from '@/components/directory-loading-skeleton';
import { CrmEditor } from '@/components/crm-editor';
import { LeadActions } from '@/components/lead-actions';
import { ContactEnrollBar } from '@/components/contact-enroll-bar';
import { MAX_ENROLL } from '@/lib/sequences';
import { useDirectorySearch } from '@/hooks/use-directory-search';
import { errorText, usePoll } from '@/lib/glyph';
import { SalesforceDirectory, SourceSwitch } from '@/components/salesforce-crm';
import type { CrmSource } from '@/lib/salesforce-crm';
import { STAGES, STAGE_INFO, sectionStages, type CrmSection } from '@/lib/crm';

const TITLES: Record<CrmSection, string> = {
  leads: 'Leads',
  opportunities: 'Opportunities',
};

function params(
  section: CrmSection,
  offset: number,
  search: string,
  stage: CrmStage | '',
): ListCrmRecordsParams {
  const p: ListCrmRecordsParams = { section, offset };
  if (search) p.search = search;
  if (stage) p.stage = stage;
  return p;
}

function StageCell({ r }: { r: CrmRecord }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span
        className="truncate text-sm"
        data-testid={`text-stage-${r.contactId}`}
      >
        {r.stage ?? 'Unclassified'}
        {r.closedOutcome ? ` · ${r.closedOutcome}` : ''}
      </span>
      <span className="font-mono text-[10px] uppercase text-muted-foreground">
        {r.manual ? 'manual' : 'auto'}
      </span>
    </span>
  );
}

function Row({
  r,
  active,
  onPick,
  selected,
  onToggle,
}: {
  r: CrmRecord;
  active: boolean;
  onPick: () => void;
  selected?: boolean;
  onToggle?: () => void;
}) {
  return (
    <li className={onToggle ? 'flex items-center' : ''}>
      {onToggle && (
        <input
          type="checkbox"
          aria-label={`Select ${r.name || r.email}`}
          checked={selected ?? false}
          onChange={onToggle}
          className="ml-3 size-4 shrink-0 accent-[hsl(var(--primary))]"
        />
      )}
      <button
        type="button"
        onClick={onPick}
        aria-pressed={active}
        data-testid={`row-crm-${r.contactId}`}
        className={`grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[1.4fr_1.2fr_0.9fr] ${active ? 'bg-secondary' : ''}`}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">
            {r.name || r.email}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {r.email}
            {r.company ? ` · ${r.company}` : ''}
          </span>
          {r.salesforceLeadId && (
            <span
              className="block truncate font-mono text-[10px] text-muted-foreground"
              data-testid={`text-salesforce-lead-id-${r.contactId}`}
            >
              Salesforce Lead ID · {r.salesforceLeadId}
            </span>
          )}
        </span>
        <StageCell r={r} />
        <span className="hidden text-right font-mono text-[11px] text-muted-foreground md:block">
          {r.sent}s {r.opens}o {r.clicks}c {r.replies}r {r.booked}b
        </span>
      </button>
    </li>
  );
}

function Glossary() {
  return (
    <details
      className="border border-border bg-card text-xs"
      data-testid="glossary-crm"
    >
      <summary className="cursor-pointer px-4 py-2.5 font-mono uppercase tracking-wider text-muted-foreground">
        Stage glossary · POC = Point of Contact
      </summary>
      <dl className="grid gap-x-4 gap-y-1.5 px-4 pb-3 sm:grid-cols-[auto_1fr]">
        {STAGES.map((s) => (
          <div key={s} className="contents">
            <dt className="font-medium">
              {s}{' '}
              <span className="font-mono text-muted-foreground">
                ({STAGE_INFO[s].short})
              </span>
            </dt>
            <dd className="text-muted-foreground">
              {STAGE_INFO[s].text}{' '}
              {STAGE_INFO[s].auto ? 'Automatic.' : 'Manual only.'}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function CrmWorkspace({
  section,
  defaultSource = 'salesforce',
}: {
  section: CrmSection;
  defaultSource?: CrmSource;
}) {
  const [source, setSource] = useState<CrmSource>(defaultSource);
  const sw = <SourceSwitch source={source} onSource={setSource} />;
  return source === 'salesforce' ? (
    <SalesforceDirectory key={section} section={section} sourceSwitch={sw} />
  ) : (
    <GlyphDirectory key={section} section={section} sourceSwitch={sw} />
  );
}

function useGlyphDirectory(section: CrmSection) {
  const { input, search, offset, setOffset, onSearch, reset } =
    useDirectorySearch();
  const [stage, setStage] = useState<CrmStage | ''>('');
  const [picked, setPicked] = useState<CrmRecord | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) =>
    setSelected((ids) =>
      ids.includes(id)
        ? ids.filter((x) => x !== id)
        : ids.length < MAX_ENROLL
          ? [...ids, id]
          : ids,
    );
  const poll = usePoll();
  const p = params(section, offset, search, stage);
  const q = useListCrmRecords(p, {
    query: {
      queryKey: getListCrmRecordsQueryKey(p),
      placeholderData: keepPreviousData,
      refetchInterval: poll,
    },
  });
  const data = q.data;
  const current = picked
    ? (data?.items.find((r) => r.contactId === picked.contactId) ?? picked)
    : null;
  const filtered = !!(search || stage);
  const onChanged = () => {
    reset();
    setStage('');
    setPicked(null);
  };
  return {
    input,
    search,
    offset,
    setOffset,
    onSearch,
    stage,
    setStage,
    picked,
    setPicked,
    selected,
    setSelected,
    toggle,
    q,
    data,
    current,
    filtered,
    onChanged,
  };
}

function GlyphDirectory({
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
    setPicked,
    selected,
    setSelected,
    toggle,
    q,
    data,
    current,
    filtered,
    onChanged,
  } = useGlyphDirectory(section);
  let body;
  if (q.isLoading) {
    body = <DirectoryLoadingSkeleton />;
  } else if (q.isError || !data) {
    body = (
      <div className="p-5">
        <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
      </div>
    );
  } else if (!data.items.length) {
    body = (
      <EmptyState
        title={
          filtered ? 'No matches' : `No ${TITLES[section].toLowerCase()} yet`
        }
        body={emptyCrmMessage(section, filtered)}
      />
    );
  } else {
    body = (
      <>
        <ul className="divide-y divide-border">
          {data.items.map((r) => (
            <Row
              key={r.contactId}
              r={r}
              active={current?.contactId === r.contactId}
              onPick={() => setPicked(r)}
              selected={selected.includes(r.contactId)}
              onToggle={
                section === 'leads' && r.canEdit !== false
                  ? () => toggle(r.contactId)
                  : undefined
              }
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
          onOffset={setOffset}
        />
      </>
    );
  }

  return (
    <div className="rise space-y-5">
      <SectionHead
        kicker="Glyph records"
        title={TITLES[section]}
        right={
          <div className="flex items-center gap-3">
            <span
              className="font-mono text-xs text-muted-foreground"
              data-testid="text-crm-total"
            >
              {data ? `${data.total} total` : ''}
            </span>
            {sourceSwitch}
          </div>
        }
      />
      <Caveat>
        Automatic stages follow send, then engagement, then reply, then booking.
        Pixel loads and link requests are approximate and can be automated;
        activity on a shared message does not identify an individual. Replies to
        shared messages cannot identify a POC automatically, so set those stages
        by hand. Website data is not collected here, so marketing stages are
        manual. Post-chat, contract, ghost, nurture, and closed stages always
        need your input; Glyph never assumes a meeting happened.
      </Caveat>
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 border border-border bg-card">
          {section === 'leads' && <LeadActions onChanged={onChanged} />}
          {section === 'leads' && (
            <ContactEnrollBar
              selected={selected}
              onClear={() => setSelected([])}
            />
          )}
          <div className="flex flex-col gap-2 border-b border-border px-3 py-2.5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input
                type="search"
                value={input}
                maxLength={200}
                aria-label="Search records"
                onChange={(e) => onSearch(e.target.value)}
                placeholder="Search name, email, or company"
                data-testid="input-crm-search"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <select
              aria-label="Filter by stage"
              data-testid="select-crm-filter"
              value={stage}
              onChange={(e) => {
                setStage(e.target.value as CrmStage | '');
                setOffset(0);
              }}
              className="rounded-sm border border-input bg-background px-2 py-1 text-xs"
            >
              <option value="">All stages</option>
              {sectionStages(section).map((s) => (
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
            <CrmEditor
              key={current.contactId}
              record={current}
              onClose={() => setPicked(null)}
            />
          ) : (
            <p className="border border-dashed border-border p-4 text-xs text-muted-foreground">
              Select a record to edit its stage, outcome, and notes.
            </p>
          )}
          <Glossary />
        </div>
      </div>
    </div>
  );
}

function emptyCrmMessage(section: CrmSection, filtered: boolean) {
  if (filtered) return 'Nothing matches this search or stage filter.';
  return section === 'leads'
    ? 'Add a lead by hand or import a CSV. Contacts Glyph imports from Gmail also appear here.'
    : 'Move a record into an opportunity stage to see it here.';
}
