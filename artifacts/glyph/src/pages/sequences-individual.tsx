import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link, useLocation, useSearch } from 'wouter';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import {
  getGetIndividualSequenceQueryKey,
  getListIndividualSequencesQueryKey,
  useGetIndividualSequence,
  useListIndividualSequences,
  type ListIndividualSequences200,
  type ListIndividualSequencesStatus,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SectionHead } from '@/components/bits';
import { IndividualReview } from '@/components/individual-review';
import { IndividualArchive } from '@/components/individual-archive';
import { IndividualBulkSchedule } from '@/components/individual-bulk-schedule';
import { IndividualBulkApproval } from '@/components/individual-bulk-approval';
import { IndividualStepTwoSchedule } from '@/components/individual-step-two-schedule';
import { IndividualBulkSignature } from '@/components/individual-bulk-signature';
import { IndividualDraftImport } from '@/components/individual-draft-import';
import { errorText, stamp } from '@/lib/glyph';
import {
  fullName,
  isForbidden,
  notificationState,
  zoneLabel,
} from '@/lib/individual-sequences';

function Forbidden() {
  return (
    <div
      className="flex gap-3 border border-destructive/30 bg-destructive/5 p-5 text-sm"
      data-testid="state-forbidden"
    >
      <ShieldAlert className="size-4 shrink-0 text-destructive" />
      <div>
        <div className="font-medium text-destructive">Reviewer only</div>
        <p className="mt-1 text-muted-foreground">
          Only the Glyph user who connected Claude and submitted this batch can
          review it.
        </p>
      </div>
    </div>
  );
}

function McpEmpty({ approved }: { approved: boolean }) {
  return (
    <EmptyState
      title={approved ? 'Nothing approved yet' : 'No drafts waiting'}
      body={
        <div className="space-y-2 text-left">
          <p>
            Import a prepared draft JSON batch above, or submit personalized
            Salesforce outreach through Claude. Nothing sends until you approve
            it.
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-xs">
            <li>
              In Claude, add Glyph as an MCP connector and sign in with this
              account.
            </li>
            <li>
              Grant the{' '}
              <code className="rounded-[2px] bg-muted px-1 font-mono">
                glyph:sequence:draft
              </code>{' '}
              scope.
            </li>
            <li>
              Ask Claude to research your Salesforce leads and draft individual
              sequences.
            </li>
          </ol>
        </div>
      }
    />
  );
}

function Detail({ id }: { id: string }) {
  const q = useGetIndividualSequence(id, {
    query: { enabled: !!id, queryKey: getGetIndividualSequenceQueryKey(id) },
  });
  if (q.isLoading)
    return (
      <div className="space-y-3" data-testid="state-detail-loading">
        {[40, 24, 64, 64].map((h, i) => (
          <div
            key={i}
            className="animate-pulse rounded-sm bg-muted"
            style={{ height: h * 2 }}
          />
        ))}
      </div>
    );
  if (q.isError || !q.data)
    return isForbidden(q.error) ? (
      <Forbidden />
    ) : (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );
  return <IndividualReview data={q.data} />;
}

function Notifications({
  items,
}: {
  items: ListIndividualSequences200['notifications'];
}) {
  if (!items.length) return null;
  const failed = items.some((n) => notificationState(n) === 'failed');
  return (
    <div
      className="border border-border bg-card px-4 py-3 text-xs"
      data-testid="section-notifications"
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        Batch notifications
      </div>
      <ul className="mt-2 space-y-1">
        {items.map((n, i) => {
          const state = notificationState(n);
          return (
            <li
              key={i}
              className="flex flex-wrap gap-x-3 font-mono"
              data-testid={`row-notification-${i}`}
            >
              <span>{n.batchId.slice(0, 8)}</span>
              <span>{n.channel}</span>
              <span
                className={NOTE_TONE[state]}
                data-testid={`status-notification-${i}`}
              >
                {state === 'pending' ? `pending (${n.status})` : n.status}
              </span>
              {n.lastError && (
                <span className="text-destructive">{n.lastError}</span>
              )}
            </li>
          );
        })}
      </ul>
      {failed && (
        <p className="mt-2 text-muted-foreground">
          Failed notifications are informational; review drafts here directly.
        </p>
      )}
    </div>
  );
}

const NOTE_TONE = {
  failed: 'text-destructive',
  pending: 'text-muted-foreground',
  sent: 'text-[hsl(176_45%_28%)]',
} as const;

function QueueBody({
  q,
  approved,
  selected,
  onPick,
}: {
  q: UseQueryResult<ListIndividualSequences200, unknown>;
  approved: boolean;
  selected: string;
  onPick: (id: string) => void;
}) {
  if (q.isLoading)
    return (
      <ul className="divide-y divide-border" data-testid="state-loading">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="space-y-2 px-4 py-3">
            <span className="block h-3 w-32 animate-pulse rounded-sm bg-muted" />
            <span className="block h-2.5 w-44 animate-pulse rounded-sm bg-muted" />
          </li>
        ))}
      </ul>
    );
  if (q.isError || !q.data)
    return (
      <div className="p-4">
        {isForbidden(q.error) ? (
          <Forbidden />
        ) : (
          <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
        )}
      </div>
    );
  if (!q.data.drafts.length) return <McpEmpty approved={approved} />;
  return (
    <ul className="divide-y divide-border">
      {q.data.drafts.map((d) => (
        <li key={d.id}>
          <button
            onClick={() => onPick(d.id)}
            data-testid={`button-draft-${d.id}`}
            className={`block w-full px-4 py-3 text-left hover:bg-secondary/60 ${selected === d.id ? 'border-l-2 border-primary bg-secondary/70' : ''}`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium">
                {fullName(d)}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {d.steps.length} steps
              </span>
            </div>
            <div className="truncate text-xs text-muted-foreground">
              {d.company}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-muted-foreground">
              <span>{zoneLabel(d)}</span>
              <span>{stamp(d.createdAt)}</span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Pager({
  offset,
  canPrev,
  next,
  onPrev,
  onNext,
}: {
  offset: number;
  canPrev: boolean;
  next: number | null;
  onPrev: () => void;
  onNext: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-border px-3 py-2 text-xs">
      <button
        disabled={!canPrev}
        onClick={onPrev}
        data-testid="button-page-prev"
        className="rounded-sm px-2 py-1 font-medium disabled:opacity-40"
      >
        Previous
      </button>
      <span className="font-mono text-[10px] text-muted-foreground">
        from {offset + 1}
      </span>
      <button
        disabled={next === null}
        onClick={() => next !== null && onNext(next)}
        data-testid="button-page-next"
        className="rounded-sm px-2 py-1 font-medium disabled:opacity-40"
      >
        Next
      </button>
    </div>
  );
}

const TABS = ['pending_review', 'approved'] as const;

export default function IndividualSequencesPage() {
  const search = useSearch();
  const [, go] = useLocation();
  const selected = new URLSearchParams(search).get('draft') ?? '';
  const [status, setStatus] =
    useState<ListIndividualSequencesStatus>('pending_review');
  const [offsets, setOffsets] = useState<number[]>([0]);
  const offset = offsets[offsets.length - 1];
  const params = { status, offset };
  const q = useListIndividualSequences(params, {
    query: { queryKey: getListIndividualSequencesQueryKey(params) },
  });

  return (
    <div className="rise space-y-5">
      <Link
        href="/sequences"
        data-testid="link-back-sequences"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Sequences
      </Link>
      <SectionHead
        kicker="Drafted by Claude, approved by you"
        title="Individual lead review"
      />
      {q.isSuccess && (
        <IndividualDraftImport
          onImported={() => {
            setOffsets([0]);
            setStatus('pending_review');
            go('/sequences/individual');
          }}
        />
      )}
      {q.isSuccess && (
        <IndividualArchive
          onArchived={() => {
            setOffsets([0]);
            setStatus('pending_review');
            go('/sequences/individual');
          }}
        />
      )}
      {status === 'pending_review' && q.data && !q.isError && (
        <>
          <IndividualBulkApproval />
          <IndividualBulkSignature />
          <IndividualStepTwoSchedule />
          <IndividualBulkSchedule />
        </>
      )}
      <Notifications items={q.data?.notifications ?? []} />
      <div className="grid gap-5 lg:grid-cols-[20rem_1fr]">
        <aside className="border border-border bg-card lg:sticky lg:top-4 lg:self-start">
          <div className="flex border-b border-border" role="tablist">
            {TABS.map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={status === s}
                onClick={() => {
                  setStatus(s);
                  setOffsets([0]);
                }}
                data-testid={`tab-${s}`}
                className={`flex-1 px-3 py-2.5 text-xs font-semibold ${status === s ? 'border-b-2 border-primary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {s === 'pending_review' ? 'Pending review' : 'Approved'}
              </button>
            ))}
          </div>
          <QueueBody
            q={q}
            approved={status === 'approved'}
            selected={selected}
            onPick={(id) =>
              go(`/sequences/individual?draft=${encodeURIComponent(id)}`)
            }
          />
          <Pager
            offset={offset}
            canPrev={offsets.length > 1}
            next={q.data?.nextOffset ?? null}
            onPrev={() => setOffsets((o) => o.slice(0, -1))}
            onNext={(n) => setOffsets((o) => [...o, n])}
          />
        </aside>
        <main className="min-w-0">
          {selected ? (
            <Detail key={selected} id={selected} />
          ) : (
            <div
              className="dotgrid flex min-h-64 items-center justify-center border border-dashed border-border p-8 text-sm text-muted-foreground"
              data-testid="state-no-selection"
            >
              Pick a lead to review its research, copy, and schedule.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
