import { useState } from 'react';
import { Link } from 'wouter';
import {
  getListOutboundQueueQueryKey,
  useListOutboundQueue,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState, SignInNudge } from '@/components/bits';
import { HistoryPagination } from '@/components/history-pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText, stamp, useSession } from '@/lib/glyph';
import { HISTORY_PAGE_SIZE } from '@/lib/history-pagination';
import type { OutboundQueueItem } from '@workspace/api-client-react';

function queueHref(item: OutboundQueueItem) {
  if (item.source === 'email') return `/emails/${item.id}`;
  if (item.source === 'sequence')
    return item.sequenceId ? `/sequences/${item.sequenceId}` : '/sequences';
  return `/sequences/individual?draft=${encodeURIComponent(item.id)}`;
}

function statusLabel(item: OutboundQueueItem) {
  if (item.source === 'individual_review') return 'Pending review';
  if (item.source === 'sequence') {
    const labels: Record<string, string> = {
      active: 'Active',
      paused: 'Paused',
      processing: 'Processing',
      needs_attention: 'Needs attention',
    };
    return labels[item.status] ?? item.status;
  }
  const labels: Record<string, string> = {
    draft: 'Draft',
    sending: 'Sending',
    uncertain: 'Uncertain',
    failed: 'Failed',
  };
  return labels[item.status] ?? item.status;
}

function statusClass(item: OutboundQueueItem) {
  if (
    item.status === 'failed' ||
    item.status === 'uncertain' ||
    item.status === 'needs_attention'
  )
    return 'border-destructive/40 bg-destructive/5 text-destructive';
  if (item.status === 'paused' || item.status === 'pending_review')
    return 'border-amber-500/40 bg-amber-500/5 text-amber-800';
  return 'border-border bg-muted/40 text-foreground';
}

function CountCard({
  label,
  value,
  testId,
}: {
  label: string;
  value: number;
  testId: string;
}) {
  return (
    <div
      className="border border-border bg-card px-3 py-3"
      data-testid={testId}
    >
      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function QueueRow({ item }: { item: OutboundQueueItem }) {
  const dueLabel = item.scheduledAt ? 'Next step' : 'Added';
  const itemLabel =
    item.source === 'sequence' && item.stepNumber
      ? `Step ${item.stepNumber} · ${item.label}`
      : item.label;
  return (
    <tr data-testid={`row-outbound-${item.source}-${item.id}`}>
      <td className="px-4 py-3">
        <span
          className={`inline-flex whitespace-nowrap rounded-sm border px-2 py-1 font-mono text-[10px] uppercase tracking-wide ${statusClass(item)}`}
          data-testid={`status-outbound-${item.id}`}
        >
          {statusLabel(item)}
        </span>
        {item.source === 'individual_review' && (
          <div className="mt-1 text-[10px] text-muted-foreground">
            Not enrolled or authorized to send
          </div>
        )}
      </td>
      <td className="px-4 py-3">
        <div className="font-medium">
          {item.recipientName || item.recipientEmail}
        </div>
        <div className="text-xs text-muted-foreground">
          {item.recipientEmail}
        </div>
      </td>
      <td className="max-w-[320px] px-4 py-3">
        <Link
          href={queueHref(item)}
          className="block truncate font-medium hover:text-primary hover:underline"
          data-testid={`link-outbound-${item.source}-${item.id}`}
        >
          {itemLabel}
        </Link>
        <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {item.source === 'individual_review'
            ? 'Individual review'
            : item.source === 'sequence'
              ? 'Sequence'
              : 'Saved email'}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs">
        <div>{dueLabel}</div>
        <div className="text-[10px] text-muted-foreground">
          {stamp(item.scheduledAt ?? item.createdAt)}
        </div>
      </td>
    </tr>
  );
}

export function OutboundQueue() {
  const { isSignedIn } = useSession();
  const [offset, setOffset] = useState(0);
  const params = { limit: HISTORY_PAGE_SIZE, offset };
  const q = useListOutboundQueue(params, {
    query: {
      enabled: isSignedIn,
      queryKey: getListOutboundQueueQueryKey(params),
    },
  });
  const items = q.data?.items ?? [];
  const summary = q.data?.summary;

  if (!isSignedIn) return <SignInNudge what="view your unsent outreach queue" />;

  return (
    <section className="space-y-4" aria-label="Unsent outreach queue">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Unsent outreach</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Saved emails, scheduled or paused sequence steps, and individual
            drafts awaiting reviewer approval. This view does not send, retry,
            resume, or change anything. Uncertain sends need reconciliation
            before any retry.
          </p>
        </div>
        <button
          type="button"
          data-testid="button-refresh-outbound-queue"
          disabled={q.isFetching}
          onClick={() => {
            void q.refetch();
          }}
          className="rounded-sm border border-border bg-card px-3 py-2 text-sm font-medium hover:border-foreground/40 disabled:opacity-40"
        >
          {q.isFetching ? 'Refreshing…' : 'Refresh queue'}
        </button>
      </div>

      {q.isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className="h-20" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState
          error={errorText(q.error)}
          onRetry={() => q.refetch()}
        />
      ) : !q.data ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className="h-20" />
          ))}
        </div>
      ) : (
        <>
          {q.data.reviewAccess === 'restricted' && (
            <div
              className="border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm text-muted-foreground"
              data-testid="notice-review-access"
            >
              Individual review drafts are visible only to the designated
              sequence reviewer and are not included in these counts.
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <CountCard
              label="All unsent items"
              value={summary?.total ?? 0}
              testId="count-outbound-total"
            />
            <CountCard
              label="Email drafts"
              value={summary?.emailDrafts ?? 0}
              testId="count-outbound-drafts"
            />
            <CountCard
              label="Send issues"
              value={
                (summary?.emailUncertain ?? 0) + (summary?.emailFailed ?? 0)
              }
              testId="count-outbound-send-issues"
            />
            <CountCard
              label="In progress"
              value={
                (summary?.emailSending ?? 0) +
                (summary?.sequenceProcessing ?? 0)
              }
              testId="count-outbound-processing"
            />
            <CountCard
              label="Active sequence steps"
              value={summary?.sequenceActive ?? 0}
              testId="count-outbound-active"
            />
            <CountCard
              label="Paused steps"
              value={summary?.sequencePaused ?? 0}
              testId="count-outbound-paused"
            />
            <CountCard
              label="Needs attention"
              value={summary?.sequenceNeedsAttention ?? 0}
              testId="count-outbound-attention"
            />
            <CountCard
              label="Awaiting review"
              value={summary?.individualPendingReview ?? 0}
              testId="count-outbound-review"
            />
          </div>
          <div className="border border-border bg-card">
            {!items.length ? (
              <EmptyState
                title={
                  q.data.pagination.total
                    ? 'No outreach items on this page'
                    : 'No unsent outreach'
                }
                body={
                  q.data.pagination.total
                    ? 'Use the page controls to browse the remaining items.'
                    : 'Saved emails, active sequence steps, and reviewer drafts will appear here.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-2.5 font-normal">Status</th>
                      <th className="px-4 py-2.5 font-normal">
                        Primary recipient
                      </th>
                      <th className="px-4 py-2.5 font-normal">Outreach</th>
                      <th className="px-4 py-2.5 text-right font-normal">
                        Schedule
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((item) => (
                      <QueueRow key={`${item.source}-${item.id}`} item={item} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {q.data?.pagination && (
            <HistoryPagination
              scope="queue"
              unit="outbound items"
              offset={offset}
              total={q.data.pagination.total}
              itemCount={items.length}
              hasMore={q.data.pagination.hasMore}
              onOffsetChange={setOffset}
              capMessage="Older outreach items remain stored; browsing stops at the 10,000 offset limit."
              className="flex-wrap border bg-card px-4 py-3"
            />
          )}
        </>
      )}
    </section>
  );
}
