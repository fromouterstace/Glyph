import { Link } from 'wouter';
import {
  getListSdrDraftsQueryKey,
  useListSdrDrafts,
  type ListSdrDraftsParams,
  type SdrOutreachDraft,
} from '@workspace/api-client-react';
import { EmptyState, ErrorState } from '@/components/bits';
import { DraftStatusTag } from '@/components/sdr-outreach-bits';
import { Skeleton } from '@/components/ui/skeleton';
import { ago, errorText, useSession } from '@/lib/glyph';
import { SDR_POLL_MS } from '@/lib/sdr';
import { isDraftPending } from '@/lib/sdr-outreach';
import { cn } from '@/lib/utils';

export function draftHref(id: string) {
  return `/anthropic-sdr?view=outreach&draft=${encodeURIComponent(id)}`;
}

/** Polls only while something is queued or running. */
export function useSdrDraftList(domain?: string) {
  const { canRequest } = useSession();
  const params: ListSdrDraftsParams | undefined = domain
    ? { domain }
    : undefined;
  return useListSdrDrafts(params, {
    query: {
      enabled: canRequest,
      queryKey: getListSdrDraftsQueryKey(params),
      refetchInterval: (q) =>
        (q.state.data ?? []).some(isDraftPending) ? SDR_POLL_MS : false,
    },
  });
}

function Row({ d, selected }: { d: SdrOutreachDraft; selected: boolean }) {
  return (
    <li>
      <Link
        href={draftHref(d.id)}
        data-testid={`link-draft-${d.id}`}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'flex items-center justify-between gap-3 border-l-2 px-4 py-2.5 outline-none hover:bg-secondary/60 focus-visible:bg-secondary/60',
          selected ? 'border-primary bg-secondary/50' : 'border-transparent',
        )}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{d.domain}</span>
          <span className="block font-mono text-[10px] text-muted-foreground">
            rev {d.revision} · {d.recipientIds.length} recipients ·{' '}
            {ago(d.updatedAt)}
          </span>
        </span>
        <DraftStatusTag status={d.status} testId={`status-draft-${d.id}`} />
      </Link>
    </li>
  );
}

export function SdrDraftList({
  selectedId,
  domain,
}: {
  selectedId?: string | null;
  domain?: string;
}) {
  const q = useSdrDraftList(domain);
  let body;
  if (q.isLoading)
    body = (
      <div className="space-y-2 p-4" data-testid="drafts-loading">
        <Skeleton className="h-9" />
        <Skeleton className="h-9" />
      </div>
    );
  else if (q.isError)
    body = (
      <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
    );
  else if (!q.data?.length)
    body = (
      <EmptyState
        title="No outreach drafts"
        body="When drafting is on, each new company gets three researched emails here for your review."
      />
    );
  else
    body = (
      <ul className="divide-y divide-border">
        {q.data.map((d) => (
          <Row key={d.id} d={d} selected={d.id === selectedId} />
        ))}
      </ul>
    );
  return (
    <section
      className="border border-border bg-card"
      data-testid="panel-sdr-drafts"
    >
      <h2 className="flex items-baseline justify-between border-b border-border px-4 py-2.5">
        <span className="font-display text-lg font-bold">Private drafts</span>
        <span
          className="font-mono text-[11px] text-muted-foreground"
          data-testid="text-drafts-count"
        >
          {q.data?.length ?? 0}
        </span>
      </h2>
      {body}
    </section>
  );
}
