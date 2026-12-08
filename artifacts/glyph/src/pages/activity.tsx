import { useState } from 'react';
import { Link } from 'wouter';
import { Bot, CheckCheck } from 'lucide-react';
import {
  useListActivity,
  useMarkActivityRead,
  getListActivityQueryKey,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import { HistoryPagination } from '@/components/history-pagination';
import {
  Caveat,
  ReadOnlyTag,
  EmptyState,
  ErrorState,
  SectionHead,
} from '@/components/bits';
import {
  errorText,
  stamp,
  ago,
  usePoll,
  useInvalidateAll,
  useSession,
} from '@/lib/glyph';
import { useToast } from '@/hooks/use-toast';
import { HISTORY_PAGE_SIZE } from '@/lib/history-pagination';
import { cn } from '@/lib/utils';
import {
  ActivitySignalIcon,
  SIGNAL_LABEL,
} from '@/components/activity-signal-icon';
import { OutboundQueue } from '@/components/outbound-queue';

const FILTERS = [
  'all',
  'open',
  'click',
  'reply',
  'sent',
  'human',
  'automated',
] as const;
function useActivityFeed(active: boolean) {
  const poll = usePoll();
  const { isSignedIn } = useSession();
  const { toast } = useToast();
  const invalidate = useInvalidateAll();
  const [f, setF] = useState<(typeof FILTERS)[number]>('all');
  const [offset, setOffset] = useState(0);
  const params = {
    limit: HISTORY_PAGE_SIZE,
    offset,
    ...(f === 'all' ? {} : { type: f }),
  };
  const q = useListActivity(params, {
    query: {
      enabled: active,
      refetchInterval: active ? poll : false,
      queryKey: getListActivityQueryKey(params),
    },
  });
  const mark = useMarkActivityRead();
  const data = q.data?.items ?? [];
  const readOnly = !isSignedIn;
  const rows = data;
  return {
    isSignedIn,
    toast,
    invalidate,
    f,
    setF,
    offset,
    setOffset,
    q,
    mark,
    readOnly,
    rows,
  };
}

type ActivityRowData = ReturnType<typeof useActivityFeed>['rows'][number];

function ActivitySignalRow({ activity: a }: { activity: ActivityRowData }) {
  return (
    <tr
      key={a.id}
      className={cn(
        'transition-colors hover:bg-muted/40',
        !a.read && 'bg-primary/[0.035]',
      )}
      data-testid={`row-activity-${a.id}`}
    >
      <td className="px-4 py-3">
        <span className="inline-flex items-center gap-2">
          {!a.read && <span className="size-1.5 rounded-full bg-primary" />}
          <ActivitySignalIcon type={a.type} />
          <span>{SIGNAL_LABEL[a.type]}</span>
          {a.automated && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-[hsl(40_70%_90%)] px-1 font-mono text-[9px] uppercase text-[hsl(32_70%_28%)]">
              <Bot className="size-2.5" />
              auto
            </span>
          )}
        </span>
      </td>
      <td className="px-4 py-3">
        <div className="font-medium">
          {a.type === 'open' || a.type === 'click'
            ? 'Not attributed'
            : a.recipientName || a.recipientEmail}
        </div>
        {a.type !== 'open' && a.type !== 'click' && (
          <div className="text-xs text-muted-foreground">
            {a.recipientEmail}
          </div>
        )}
      </td>
      <td className="max-w-[260px] px-4 py-3">
        <Link
          href={`/emails/${a.messageId}`}
          className="block truncate hover:text-primary hover:underline"
          data-testid={`link-activity-message-${a.id}`}
        >
          {a.subject}
        </Link>
        {a.url && (
          <div className="truncate font-mono text-[10px] text-muted-foreground">
            {a.url}
          </div>
        )}
      </td>
      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
        {a.type === 'reply'
          ? 'Email reply via standard Message-ID headers'
          : a.source}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs">
        <div>{ago(a.occurredAt)}</div>
        <div className="text-[10px] text-muted-foreground">
          {stamp(a.occurredAt)}
        </div>
      </td>
    </tr>
  );
}

function ActivityFilters({
  filter,
  setFilter,
  setOffset,
}: {
  filter: (typeof FILTERS)[number];
  setFilter: (filter: (typeof FILTERS)[number]) => void;
  setOffset: (offset: number) => void;
}) {
  const labels: Record<(typeof FILTERS)[number], string> = {
    all: 'all',
    open: 'pixel loads',
    click: 'link requests',
    reply: 'reply',
    sent: 'sent',
    human: 'unflagged',
    automated: 'automated',
  };
  return (
    <div className="flex flex-wrap gap-1">
      {FILTERS.map((item) => (
        <button
          key={item}
          data-testid={`filter-${item}`}
          onClick={() => {
            setFilter(item);
            setOffset(0);
          }}
          className={cn(
            'rounded-sm px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider',
            filter === item
              ? 'bg-foreground text-background'
              : 'text-muted-foreground hover:bg-muted',
          )}
        >
          {labels[item]}
        </button>
      ))}
    </div>
  );
}

function ActivityResults({
  query,
  rows,
}: {
  query: ReturnType<typeof useActivityFeed>['q'];
  rows: ActivityRowData[];
}) {
  if (query.isLoading)
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <Skeleton key={index} className="h-12" />
        ))}
      </div>
    );
  if (query.isError)
    return (
      <div className="p-4">
        <ErrorState
          error={errorText(query.error)}
          onRetry={() => query.refetch()}
        />
      </div>
    );
  if (!rows.length)
    return (
      <EmptyState
        title={
          query.data?.pagination.total
            ? 'No signals on this page'
            : 'No signals yet'
        }
        body={
          query.data?.pagination.total
            ? 'Try a newer or older page.'
            : 'When Glyph receives an eligible pixel or tracked-link request, it appears here within about ten seconds.'
        }
      />
    );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-border text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            <th className="px-4 py-2.5 font-normal">Signal</th>
            <th className="px-4 py-2.5 font-normal">Participant</th>
            <th className="px-4 py-2.5 font-normal">Message</th>
            <th className="px-4 py-2.5 font-normal">Source</th>
            <th className="px-4 py-2.5 text-right font-normal">When</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((activity) => (
            <ActivitySignalRow key={activity.id} activity={activity} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ActivityPage() {
  const [view, setView] = useState<'signals' | 'queue'>(() =>
    new URLSearchParams(window.location.search).get('tab') === 'queue'
      ? 'queue'
      : 'signals',
  );
  const {
    isSignedIn,
    toast,
    invalidate,
    f,
    setF,
    offset,
    setOffset,
    q,
    mark,
    readOnly,
    rows,
  } = useActivityFeed(view === 'signals');
  return (
    <div className="space-y-6">
      <SectionHead
        kicker="Engagement feed"
        title={
          <span className="flex items-center gap-3">
            Activity {readOnly && <ReadOnlyTag />}
          </span>
        }
        right={
          view === 'signals' ? (
            <button
              data-testid="button-mark-read"
              disabled={!isSignedIn || mark.isPending}
              onClick={() =>
                mark.mutate(undefined, {
                  onSuccess: () => {
                    invalidate();
                    toast({ title: 'All caught up' });
                  },
                  onError: (e) =>
                    toast({
                      title: 'Could not mark read',
                      description: errorText(e),
                      variant: 'destructive',
                    }),
                })
              }
              className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-sm font-medium hover:border-foreground/40 disabled:opacity-40"
            >
              <CheckCheck className="size-4" /> Mark all read
            </button>
          ) : null
        }
      />
      <div
        className="flex border-b border-border"
        role="tablist"
        aria-label="Activity views"
      >
        {(['signals', 'queue'] as const).map((tab) => (
          <button
            key={tab}
            id={`activity-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={view === tab}
            aria-controls="activity-tab-panel"
            data-testid={`tab-${tab}`}
            onClick={() => setView(tab)}
            className={cn(
              'border-b-2 px-4 py-2 text-sm',
              view === tab
                ? 'border-primary font-medium text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {tab === 'signals' ? 'Signals' : 'Outreach queue'}
          </button>
        ))}
      </div>
      <div
        id="activity-tab-panel"
        role="tabpanel"
        aria-labelledby={`activity-tab-${view}`}
        data-testid={`panel-${view}`}
      >
        {view === 'queue' ? (
          <OutboundQueue />
        ) : (
          <>
            <Caveat>
              <strong>Source</strong> classifies request patterns; it does not
              verify who fetched a pixel or requested a link. Image proxies
              (Gmail, Apple MPP) may load pixels without a human, and security
              scanners often request links seconds after delivery. Those are
              marked <em>auto</em>. Pixel and link-request signals are not
              attributed to an individual recipient.
              <strong>Replies</strong> are matched by standard
              In-Reply-To/References headers, so they work whatever mail service
              the recipient uses; auto-replies, bounces and your own follow-ups
              are skipped. Gmail sync scans only your 100 most recent received
              messages from the last 30 days. Pixel counts are measured image
              requests and are never inferred from replies. No signal here is a
              guaranteed read. During exceptional request bursts, safety limits
              may still serve an image or redirect without recording another
              event, so counts can understate excess requests.
            </Caveat>
            <ActivityFilters
              filter={f}
              setFilter={setF}
              setOffset={setOffset}
            />
            <div className="border border-border bg-card">
              <ActivityResults query={q} rows={rows} />
            </div>
            {q.data?.pagination && (
              <HistoryPagination
                scope="activity"
                unit="signals"
                offset={offset}
                total={q.data.pagination.total}
                itemCount={rows.length}
                hasMore={q.data.pagination.hasMore}
                onOffsetChange={setOffset}
                capMessage="Older signals remain stored; browsing stops at the 10,000 offset limit. All-time totals remain complete."
                className="flex-wrap border bg-card px-4 py-3"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
