import { ActivitySignalIcon } from '@/components/activity-signal-icon';
import { Link } from 'wouter';
import { ArrowUpRight, Bot } from 'lucide-react';
import type {
  Activity,
  Connection,
  Overview,
} from '@workspace/api-client-react';
import {
  DEFAULT_DASHBOARD_PREFERENCES,
  visibleOverviewMetrics,
  type DashboardMetric,
  type DashboardPreferences,
} from '@/lib/dashboard-preferences';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState, Stat } from '@/components/bits';
import { ago, errorText, pct } from '@/lib/glyph';
import { cn } from '@/lib/utils';

type QueryView<T> = {
  data?: T;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void | Promise<unknown>;
};

export function ConnectionWarning({
  connection,
  signedIn,
}: {
  connection?: Connection;
  signedIn: boolean;
}) {
  if (!signedIn || !connection || connection.authorized) return null;
  return (
    <div
      className="border border-[hsl(var(--chart-4))]/50 bg-[hsl(40_70%_52%/0.08)] p-4 text-sm"
      data-testid="text-connection-warning"
    >
      <div className="font-semibold">This account can't send yet.</div>
      <p className="mt-1 text-muted-foreground">{connection.message}</p>
    </div>
  );
}

const overviewMetricColumns: Record<number, string> = {
  1: 'md:grid-cols-1',
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-3',
  4: 'md:grid-cols-4',
  5: 'md:grid-cols-5',
};

function OverviewMetric({
  metric,
  overview,
}: {
  metric: DashboardMetric;
  overview: Overview;
}) {
  switch (metric) {
    case 'sent':
      return (
        <Stat
          label="Sent"
          value={overview.totalSent}
          hint="confirmed in Gmail"
        />
      );
    case 'pixelLoads':
      return (
        <Stat
          label="Pixel loads"
          value={overview.totalOpens}
          hint="measured image requests"
          delay={40}
        />
      );
    case 'clicks':
      return (
        <Stat
          label="Click signals"
          value={overview.totalClicks}
          hint="link redirects"
          delay={80}
        />
      );
    case 'pixelLoadRate':
      return (
        <Stat
          label="Pixel-load rate"
          value={pct(overview.openRate)}
          accent
          delay={120}
          hint="of tracked sends"
        />
      );
    case 'trackedLinkRate':
      return (
        <Stat
          label="Tracked-link rate"
          value={pct(overview.clickRate)}
          delay={160}
          hint={`${overview.unreadCount} unread signals`}
        />
      );
  }
}

function OutreachOperations({
  summary,
  loading,
}: {
  summary?: Overview['outreach'];
  loading: boolean;
}) {
  const counts = summary
    ? [
        {
          id: 'active-sequences',
          label: 'Active sequences',
          value: summary.activeSequences,
          hint: 'enabled sequence definitions',
        },
        {
          id: 'active-enrollments',
          label: 'Active recipients',
          value: summary.activeEnrollments,
          hint: 'scheduled sequence enrollments',
        },
        {
          id: 'due-enrollments',
          label: 'Due steps',
          value: summary.dueEnrollments,
          hint: 'scheduled time has passed',
        },
        {
          id: 'processing-enrollments',
          label: 'Processing',
          value: summary.processingEnrollments,
          hint: 'enrollments marked processing',
        },
        {
          id: 'paused-enrollments',
          label: 'Paused recipients',
          value: summary.pausedEnrollments,
          hint: 'including paused sequences',
        },
        {
          id: 'needs-attention-enrollments',
          label: 'Needs attention',
          value: summary.needsAttentionEnrollments,
          hint: 'sequence enrollments on hold',
        },
        {
          id: 'draft-emails',
          label: 'Unsent drafts',
          value: summary.draftEmails,
          hint: 'saved message records',
        },
        {
          id: 'sending-emails',
          label: 'Sending',
          value: summary.sendingEmails,
          hint: 'message status is sending',
        },
        {
          id: 'uncertain-emails',
          label: 'Uncertain sends',
          value: summary.uncertainEmails,
          hint: 'reconcile before any retry',
        },
        {
          id: 'failed-emails',
          label: 'Failed sends',
          value: summary.failedEmails,
          hint: 'known failed message status',
        },
      ]
    : [];

  return (
    <section
      className="space-y-3"
      aria-label="Outreach operations"
      data-testid="outreach-operations"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">
            Outreach operations
          </h2>
          <p className="mt-1 max-w-4xl text-xs text-muted-foreground">
            Owner-scoped status snapshot. Active sequences are enabled
            definitions, not a worker heartbeat. Due steps are active
            enrollments past their scheduled time. Needs attention counts
            enrollments; failed/uncertain counts messages, so those categories
            can overlap. This view is read-only and never triggers sends or
            retries.
          </p>
        </div>
        <div className="flex shrink-0 gap-3">
          <Link
            href="/sequences"
            data-testid="link-dashboard-sequences"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Sequences <ArrowUpRight className="size-3" />
          </Link>
          <Link
            href="/activity?tab=queue"
            data-testid="link-dashboard-outreach-queue"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            Outreach queue <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </div>
      {loading ? (
        <div className="grid grid-cols-2 border-l border-t border-border bg-card sm:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 10 }, (_, index) => (
            <div key={index} className="border-b border-r border-border p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-3 h-9 w-14" />
            </div>
          ))}
        </div>
      ) : !summary ? (
        <div
          className="border border-border bg-card p-4 text-sm text-muted-foreground"
          data-testid="outreach-summary-unavailable"
        >
          Outreach status is not available from this server version yet.
        </div>
      ) : (
        <div className="grid grid-cols-2 border-l border-t border-border bg-card sm:grid-cols-3 xl:grid-cols-5">
          {counts.map((count) => (
            <div
              key={count.id}
              data-testid={`outreach-stat-${count.id}`}
              className="contents"
            >
              <Stat label={count.label} value={count.value} hint={count.hint} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function OverviewStats({
  query,
  metrics = DEFAULT_DASHBOARD_PREFERENCES.metrics,
}: {
  query: QueryView<Overview>;
  metrics?: DashboardPreferences['metrics'];
}) {
  const o = query.data;
  const visibleMetrics = visibleOverviewMetrics(metrics);
  if (query.isError)
    return (
      <ErrorState
        error={errorText(query.error)}
        onRetry={() => query.refetch()}
      />
    );
  return (
    <div className="space-y-6">
      {visibleMetrics.length === 0 ? (
        <div className="border border-border bg-card p-5 text-sm text-muted-foreground">
          No overview metrics selected.
        </div>
      ) : (
        <div
          className={cn(
            'grid grid-cols-2 border-l border-t border-border bg-card',
            overviewMetricColumns[visibleMetrics.length],
          )}
          data-testid="overview-metrics"
        >
          {query.isLoading || !o
            ? Array.from({ length: visibleMetrics.length }).map((_, index) => (
                <div
                  key={index}
                  className="border-b border-r border-border p-5"
                >
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="mt-3 h-9 w-20" />
                </div>
              ))
            : visibleMetrics.map((metric) => (
                <OverviewMetric key={metric} metric={metric} overview={o} />
              ))}
        </div>
      )}
      <OutreachOperations
        summary={o?.outreach}
        loading={query.isLoading || !o}
      />
    </div>
  );
}

export function ActivityPreview({
  query: act,
}: {
  query: QueryView<{ items: Activity[] }>;
}) {
  return (
    <section className="border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <h2 className="font-display text-lg font-bold">Latest signals</h2>
        <Link
          href="/activity"
          data-testid="link-all-activity"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          All activity <ArrowUpRight className="size-3" />
        </Link>
      </div>
      {act.isLoading ? (
        <div className="space-y-3 p-5">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-10" />
          ))}
        </div>
      ) : act.isError ? (
        <div className="p-5">
          <ErrorState
            error={errorText(act.error)}
            onRetry={() => act.refetch()}
          />
        </div>
      ) : !act.data?.items.length ? (
        <p className="p-5 text-sm text-muted-foreground">No signals yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {act.data.items.slice(0, 7).map((activity) => (
            <li key={activity.id}>
              <Link
                href={`/emails/${activity.messageId}`}
                data-testid={`row-signal-${activity.id}`}
                className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/50"
              >
                <span
                  className={cn(
                    'flex size-7 items-center justify-center rounded-sm',
                    activity.type === 'click'
                      ? 'bg-primary/10 text-primary'
                      : activity.type === 'open'
                        ? 'bg-[hsl(var(--chart-2)/0.12)] text-[hsl(var(--chart-2))]'
                        : activity.type === 'reply'
                          ? 'bg-accent text-accent-foreground'
                          : 'bg-secondary',
                  )}
                >
                  <ActivitySignalIcon type={activity.type} compact />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">
                    {activity.type === 'open' || activity.type === 'click' ? (
                      <span className="font-medium">
                        {activity.type === 'open'
                          ? 'Pixel load recorded'
                          : 'Tracked link requested'}
                      </span>
                    ) : (
                      <>
                        <span className="font-medium">
                          {activity.recipientName || activity.recipientEmail}
                        </span>{' '}
                        <span className="text-muted-foreground">
                          {activity.type === 'sent'
                            ? 'was sent'
                            : activity.type === 'reply'
                              ? 'replied'
                              : 'signal'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {activity.subject}
                  </div>
                </div>
                {activity.automated && (
                  <Bot
                    className="size-3.5 text-[hsl(32_70%_38%)]"
                    aria-label="Likely automated"
                  />
                )}
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {ago(activity.occurredAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
