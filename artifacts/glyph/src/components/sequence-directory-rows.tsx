import { Link } from 'wouter';
import { Layers } from 'lucide-react';
import type { Sequence, SequenceGroup } from '@workspace/api-client-react';
import { SequenceStatusTag } from '@/components/sequence-bits';
import { errorText, stamp } from '@/lib/glyph';
import { delayLabel } from '@/lib/sequences';

const rowClass =
  'grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 outline-none hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[1.5fr_1.5fr_0.7fr_0.8fr]';

// Hide member rows only when the viewer's group list loaded successfully.
export function splitDirectory(
  sequences: Sequence[],
  groups: SequenceGroup[] | undefined,
) {
  const shown = groups ?? [];
  const grouped = new Set(shown.flatMap((g) => g.sequenceIds));
  return {
    groups: shown,
    list: sequences.filter((s) => !grouped.has(s.id)),
  };
}

export function GroupRow({ g }: { g: SequenceGroup }) {
  return (
    <li>
      <Link
        href={`/sequences/groups/${g.id}`}
        data-testid={`link-group-${g.id}`}
        className={rowClass}
      >
        <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <Layers className="size-3.5 shrink-0 text-primary" />
          <span className="truncate">{g.name}</span>
        </span>
        <span className="hidden font-mono text-[11px] text-muted-foreground md:inline">
          {g.sequenceIds.length} sequences · reporting only
        </span>
        <span className="font-mono text-[10px] uppercase text-primary">
          {g.reportType === 'cohort' ? 'cohort' : 'group'}
        </span>
        <span className="hidden text-right font-mono text-[11px] text-muted-foreground md:inline">
          {stamp(g.updatedAt)}
        </span>
      </Link>
    </li>
  );
}

export function SequenceRow({ s }: { s: Sequence }) {
  return (
    <li>
      <Link
        href={`/sequences/${s.id}`}
        data-testid={`link-sequence-${s.id}`}
        className={rowClass}
      >
        <span className="truncate text-sm font-medium">{s.name}</span>
        <span className="order-last col-span-2 flex flex-wrap items-center gap-1 font-mono text-[10px] text-muted-foreground md:order-none md:col-span-1">
          {s.steps.map((st, i) => (
            <span key={i} className="rounded-[2px] bg-muted px-1 py-0.5">
              {i === 0 ? '' : '+'}
              {delayLabel(st.delayHours)}
            </span>
          ))}
        </span>
        <SequenceStatusTag status={s.status} />
        <span className="hidden text-right font-mono text-[11px] text-muted-foreground md:inline">
          {stamp(s.createdAt)}
        </span>
      </Link>
    </li>
  );
}

export function GroupsError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      data-testid="state-groups-error"
      className="flex flex-wrap items-center gap-2 border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs text-destructive"
    >
      Could not load your reporting groups: {errorText(error)}. Showing every
      sequence individually.
      <button
        className="underline"
        onClick={onRetry}
        data-testid="button-groups-retry"
      >
        Retry
      </button>
    </div>
  );
}

export function DirectoryLoading() {
  return (
    <ul className="divide-y divide-border" data-testid="state-loading">
      {Array.from({ length: 5 }).map((_, i) => (
        <li key={i} className="flex gap-3 px-4 py-3.5">
          <span className="h-3 w-48 animate-pulse rounded-sm bg-muted" />
          <span className="ml-auto h-3 w-20 animate-pulse rounded-sm bg-muted" />
        </li>
      ))}
    </ul>
  );
}
