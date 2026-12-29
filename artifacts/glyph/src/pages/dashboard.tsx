import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { useUser } from '@clerk/react';
import { ArrowUpRight, Download, Settings2 } from 'lucide-react';
import {
  ActivityPreview,
  ConnectionWarning,
  OverviewStats,
} from '@/components/dashboard-sections';
import { DashboardPreferencesDialog } from '@/components/dashboard-preferences-dialog';
import { MessageEngagement } from '@/components/engagement';
import { EngagementAnalysis } from '@/components/engagement-analysis';
import {
  useGetOverview,
  useListActivity,
  useListMessages,
  useGetConnection,
  getGetOverviewQueryKey,
  getListActivityQueryKey,
  type Message,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Avatar,
  Caveat,
  DailyBars,
  ReadOnlyTag,
  EmptyState,
  ErrorState,
  StatusPill,
} from '@/components/bits';
import { GMAIL_URL, SyncGmailButton } from '@/components/gmail-sync';
import { ago, errorText, usePoll, useSession } from '@/lib/glyph';
import {
  dashboardSectionLayout,
  type DashboardSection,
  visibleDashboardSections,
} from '@/lib/dashboard-preferences';
import { useDashboardPreferences } from '@/hooks/use-dashboard-preferences';

type DashboardPreferencesState = ReturnType<
  typeof useDashboardPreferences
>['preferences'];

function isEmptyDashboard(
  overview: { readOnly: boolean; totalSent: number } | undefined,
  messagesAreEmpty: boolean,
) {
  return Boolean(
    overview &&
    !overview.readOnly &&
    overview.totalSent === 0 &&
    messagesAreEmpty,
  );
}

function visibleSectionsFor(
  preferences: DashboardPreferencesState,
  empty: boolean,
) {
  return visibleDashboardSections(preferences).filter(
    (section) => section === 'overview' || !empty,
  );
}

function hasBalancedSignalPair(sections: DashboardSection[]) {
  return sections.includes('daily') && sections.includes('activity');
}

function useDashboardData() {
  const { isSignedIn } = useSession();
  const { user } = useUser();
  const userId = isSignedIn ? user?.id : undefined;
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const {
    preferences,
    update: changePreferences,
    reset: resetPreferences,
  } = useDashboardPreferences(userId);
  const poll = usePoll();
  const activityParams = { limit: 5, offset: 0 };
  const messageParams = { limit: 5, offset: 0 };
  const ov = useGetOverview({
    query: { refetchInterval: poll, queryKey: getGetOverviewQueryKey() },
  });
  const act = useListActivity(activityParams, {
    query: {
      refetchInterval: poll,
      queryKey: getListActivityQueryKey(activityParams),
    },
  });
  const msgs = useListMessages(messageParams);
  const conn = useGetConnection();
  const o = ov.data;
  const readOnly = o?.readOnly ?? !isSignedIn;
  const empty = isEmptyDashboard(
    o,
    msgs.isSuccess && msgs.data.items.length === 0,
  );
  return {
    isSignedIn,
    customizeOpen,
    setCustomizeOpen,
    preferences,
    changePreferences,
    resetPreferences,
    ov,
    act,
    msgs,
    conn,
    o,
    readOnly,
    empty,
  };
}

export default function Dashboard() {
  const {
    isSignedIn,
    customizeOpen,
    setCustomizeOpen,
    preferences,
    changePreferences,
    resetPreferences,
    ov,
    act,
    msgs,
    conn,
    o,
    readOnly,
    empty,
  } = useDashboardData();
  const sectionContent: Record<DashboardSection, ReactNode> = {
    overview: <OverviewStats query={ov} metrics={preferences.metrics} />,
    daily: (
      <section className="h-full border border-border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Daily signal</h2>
          <span className="font-mono text-[10px] uppercase text-muted-foreground">
            {o?.daily.length ?? 0} days
          </span>
        </div>
        {ov.isLoading ? (
          <Skeleton className="h-44 w-full" />
        ) : (
          <DailyBars daily={o?.daily ?? []} />
        )}
      </section>
    ),
    activity: <ActivityPreview query={act} />,
    messages: (
      <RecentMessages
        isLoading={msgs.isLoading}
        isError={msgs.isError}
        error={msgs.error}
        items={msgs.data?.items}
        onRetry={() => {
          void msgs.refetch();
        }}
      />
    ),
  };
  const visibleSections = visibleSectionsFor(preferences, empty);
  const balancedPairVisible = hasBalancedSignalPair(visibleSections);

  return (
    <div className="space-y-8">
      <DashboardHeader
        isSignedIn={isSignedIn}
        readOnly={readOnly}
        onCustomize={() => setCustomizeOpen(true)}
      />

      <ConnectionWarning connection={conn.data} signedIn={isSignedIn} />
      <section
        className="grid grid-cols-1 gap-6 md:grid-cols-12"
        data-testid="dashboard-sections"
        data-layout={preferences.layout}
      >
        {visibleSections.map((section) => (
          <div
            key={section}
            className={dashboardSectionLayout(
              section,
              preferences.layout,
              balancedPairVisible,
            )}
            data-testid={`section-dashboard-${section}`}
          >
            {sectionContent[section]}
          </div>
        ))}
      </section>

      {isSignedIn && !empty && <EngagementAnalysis />}

      {empty ? (
        <div className="border border-border bg-card">
          <EmptyState
            title="Nothing sent yet. That's honest."
            body={
              <>
                Your live dashboard starts empty, with no seeded events. Install
                the Gmail extension, compose to up to 100 unique To, Cc, and Bcc
                recipients, click Add glyph, and send with Gmail. Once the send
                is confirmed from your Sent folder, signals land here.
              </>
            }
            action={
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                <Link
                  href="/gmail"
                  data-testid="link-install-empty"
                  className="rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                >
                  Install for Gmail
                </Link>
                <a
                  href={GMAIL_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-sm border border-border px-4 py-2 text-sm font-medium"
                >
                  Open Gmail
                </a>
              </div>
            }
          />
          <ol className="grid border-t border-border text-sm md:grid-cols-3">
            {[
              'Load the unpacked extension in Chrome or Edge and connect it to this origin.',
              'Sign in on the connection tab with the email that owns your Gmail.',
              'In Gmail: To, Cc or Bcc recipients, Add glyph, then Gmail Send.',
            ].map((s, i) => (
              <li
                key={i}
                className="flex gap-3 border-b border-border p-4 md:border-b-0 md:border-r last:border-r-0"
              >
                <span className="font-mono text-xs text-primary">0{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <Caveat>
        <strong>How to read these numbers.</strong> Apple Mail Privacy
        Protection and Gmail's image proxy can preload or cache the pixel,
        inflating or hiding pixel-load counts. Security scanners can follow
        links before a human does; those are flagged as automated in Activity.
        Replies are detected by standard Message-ID reference headers during
        Gmail sync, from any recipient mail service, within your 100 most recent
        received messages of the last 30 days. Pixel totals include measured
        image requests only, never inferred reads from link requests or replies;
        0 does not mean unread. Bounces aren't tracked.
      </Caveat>
      {isSignedIn && (
        <DashboardPreferencesDialog
          open={customizeOpen}
          preferences={preferences}
          onOpenChange={setCustomizeOpen}
          onChange={changePreferences}
          onReset={resetPreferences}
        />
      )}
    </div>
  );
}

function DashboardHeader({
  isSignedIn,
  readOnly,
  onCustomize,
}: {
  isSignedIn: boolean;
  readOnly: boolean;
  onCustomize: () => void;
}) {
  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="rise max-w-2xl">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            After send
          </span>
          {readOnly && <ReadOnlyTag />}
        </div>
        <h1 className="font-display mt-2 text-4xl font-extrabold leading-[0.95] md:text-6xl">
          {isSignedIn ? (
            'What your emails did next.'
          ) : (
            <>
              See what happened
              <br />
              after you hit Send.
            </>
          )}
        </h1>
        <p className="mt-4 max-w-xl text-sm text-muted-foreground md:text-base">
          Write in Gmail as usual. The Glyph extension drops a tiny pixel and
          wraps your links in the draft, then this dashboard turns what comes
          back into signals you can act on. Honest ones: a signal means an image
          loaded or a link resolved, never a guaranteed read.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {isSignedIn && (
          <button
            type="button"
            data-testid="button-customize-dashboard"
            onClick={onCustomize}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-4 py-2.5 text-sm font-medium hover:border-foreground/40"
          >
            <Settings2 className="size-4" /> Customize
          </button>
        )}
        {isSignedIn ? <SignedInDashboardActions /> : <PublicDashboardActions />}
      </div>
    </div>
  );
}

function SignedInDashboardActions() {
  return (
    <>
      <Link
        href="/gmail"
        data-testid="link-install-gmail"
        className="inline-flex items-center gap-2 rounded-sm bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-transform hover:bg-primary/90 active:scale-[0.98]"
      >
        <Download className="size-4" /> Install for Gmail
      </Link>
      <a
        href={GMAIL_URL}
        target="_blank"
        rel="noreferrer"
        data-testid="link-open-gmail-hero"
        className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-4 py-2.5 text-sm font-medium hover:border-foreground/40"
      >
        Open Gmail <ArrowUpRight className="size-4" />
      </a>
      <SyncGmailButton className="py-2.5" />
    </>
  );
}

function PublicDashboardActions() {
  return (
    <>
      <Link
        href="/sign-in"
        data-testid="link-signin-hero"
        className="inline-flex items-center gap-2 rounded-sm bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
      >
        Sign in with Gmail owner
      </Link>
      <Link
        href="/sign-up"
        data-testid="link-signup-hero"
        className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-4 py-2.5 text-sm font-medium hover:border-foreground/40"
      >
        Create account
      </Link>
    </>
  );
}

function RecentMessages({
  isLoading,
  isError,
  error,
  items,
  onRetry,
}: {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  items?: Message[];
  onRetry: () => void;
}) {
  return (
    <section className="border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <h2 className="font-display text-lg font-bold">Recent messages</h2>
        <Link
          href="/emails"
          data-testid="link-all-emails"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          All emails <ArrowUpRight className="size-3" />
        </Link>
      </div>
      {isLoading ? (
        <div className="space-y-2 p-5">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-9" />
          ))}
        </div>
      ) : isError ? (
        <div className="p-5">
          <ErrorState error={errorText(error)} onRetry={onRetry} />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          <RecentMessageRows items={items} />
        </ul>
      )}
    </section>
  );
}

function RecentMessageRows({ items }: { items?: Message[] }) {
  if (!items) {
    return (
      <li className="px-4 py-3 text-xs text-muted-foreground">
        No message data was returned.
      </li>
    );
  }

  return (
    <>
      {items.map((message) => (
        <li key={message.id}>
          <Link
            href={`/emails/${message.id}`}
            data-testid={`row-recent-${message.id}`}
            className="flex min-w-0 flex-col gap-2 px-4 py-3 hover:bg-muted/50 sm:px-5 lg:flex-row lg:items-center lg:gap-4"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar
                name={message.recipientName}
                email={message.recipientEmail}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {message.subject}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {message.recipientName || message.recipientEmail}
                </div>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                {ago(
                  message.lastActivityAt ?? message.sentAt ?? message.createdAt,
                )}
              </span>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2 pl-11 lg:pl-0">
              {message.deliverySource !== 'gmail' &&
                message.status !== 'sent' && (
                  <StatusPill status={message.status} />
                )}
              <MessageEngagement m={message} />
            </div>
          </Link>
        </li>
      ))}
    </>
  );
}
