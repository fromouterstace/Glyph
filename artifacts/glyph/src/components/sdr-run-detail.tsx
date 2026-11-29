import { Loader2, RotateCw, RefreshCcw } from 'lucide-react';
import {
  getGetSdrRunQueryKey,
  useGetSdrRun,
  type SdrRun,
} from '@workspace/api-client-react';
import { ErrorState } from '@/components/bits';
import { errorText, stamp, useSession } from '@/lib/glyph';
import { isPending, SDR_POLL_MS } from '@/lib/sdr';
import { cn } from '@/lib/utils';

export function RunStatus({ status }: { status: SdrRun['status'] }) {
  const tone = {
    queued: 'border-border text-muted-foreground',
    running: 'border-[hsl(var(--chart-4))] text-[hsl(32_70%_34%)]',
    completed: 'border-[hsl(var(--chart-2))] text-[hsl(176_45%_26%)]',
    failed: 'border-destructive/50 text-destructive',
  }[status];
  return (
    <span
      data-testid={`status-run-${status}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider',
        tone,
      )}
    >
      {isPending({ status }) && <Loader2 className="size-3 animate-spin" />}
      {status}
    </span>
  );
}

function RunLoading() {
  return (
    <div
      className="space-y-2 border border-border bg-card p-4"
      data-testid="state-run-loading"
    >
      <div className="h-3 w-40 animate-pulse bg-muted" />
      <div className="h-24 animate-pulse bg-muted" />
    </div>
  );
}

function RunHeader({
  run,
  name,
  fetching,
  onRefresh,
}: {
  run: SdrRun;
  name: string;
  fetching: boolean;
  onRefresh: () => void;
}) {
  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
      <RunStatus status={run.status} />
      <span className="text-sm font-semibold" data-testid="text-run-skill">
        {name}
      </span>
      <span className="font-mono text-[10px] text-muted-foreground">
        rev {run.revision.slice(0, 10)} · {run.mode} · {stamp(run.createdAt)}
      </span>
      <button
        data-testid="button-refresh-run"
        onClick={onRefresh}
        disabled={fetching}
        className="ml-auto inline-flex items-center gap-1 rounded-sm border border-border px-2 py-1 text-xs hover:border-foreground/40 disabled:opacity-50"
      >
        <RefreshCcw className={cn('size-3', fetching && 'animate-spin')} />
        Refresh
      </button>
    </header>
  );
}

function RunContext({ run }: { run: SdrRun }) {
  const domain = run.companyDomain
    ? ` · saved findings for ${run.companyDomain}`
    : '';
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">
        Context sent{domain}
      </summary>
      <pre
        className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words bg-muted/50 p-2 font-mono text-[11px]"
        data-testid="text-run-prompt"
      >
        {run.prompt}
      </pre>
    </details>
  );
}

function RunFailed({
  run,
  onRetryAsNew,
}: {
  run: SdrRun;
  onRetryAsNew: (run: SdrRun) => void;
}) {
  return (
    <div className="space-y-2 border border-destructive/30 bg-destructive/5 p-3">
      <p className="text-sm text-destructive" data-testid="text-run-error">
        {run.error ?? 'The run failed without a reason.'}
      </p>
      <button
        data-testid="button-retry-as-new"
        onClick={() => onRetryAsNew(run)}
        className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1 text-xs font-medium hover:border-foreground/40"
      >
        <RotateCw className="size-3" /> Load into a new request
      </button>
      <p className="text-[11px] text-muted-foreground">
        Retrying creates a separate run and needs your consent again.
      </p>
    </div>
  );
}

function RunResult({ result }: { result: string | null }) {
  return (
    <>
      <p className="text-[11px] text-muted-foreground">
        Draft only. Plain-text model output: any links, figures, or claims
        inside it are unverified and must be checked before use.
      </p>
      <pre
        data-testid="text-run-result"
        className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words border-l-2 border-primary/50 bg-background p-3 font-sans text-sm leading-relaxed"
      >
        {result ?? ''}
      </pre>
    </>
  );
}

function RunOutcome({
  run,
  onRetryAsNew,
}: {
  run: SdrRun;
  onRetryAsNew: (run: SdrRun) => void;
}) {
  if (run.status === 'failed')
    return <RunFailed run={run} onRetryAsNew={onRetryAsNew} />;
  if (run.status === 'completed') return <RunResult result={run.result} />;
  return (
    <p className="text-sm text-muted-foreground" data-testid="text-run-pending">
      Claude is drafting from the supplied context. Checking every 5 seconds;
      you can leave and return from history.
    </p>
  );
}

function useSdrRunPolling(runId: string) {
  const { canRequest } = useSession();
  return useGetSdrRun(runId, {
    query: {
      enabled: canRequest && !!runId,
      queryKey: getGetSdrRunQueryKey(runId),
      refetchInterval: (query) =>
        isPending(query.state.data) ? SDR_POLL_MS : false,
    },
  });
}

export function SdrRunDetail({
  runId,
  skillName,
  onRetryAsNew,
}: {
  runId: string;
  skillName: (skillId: string) => string | undefined;
  onRetryAsNew: (run: SdrRun) => void;
}) {
  const q = useSdrRunPolling(runId);
  const run = q.data;
  if (q.isLoading) return <RunLoading />;
  if (q.isError || !run)
    return (
      <ErrorState
        error={q.error ? errorText(q.error) : 'Run not found.'}
        onRetry={() => q.refetch()}
      />
    );
  return (
    <article
      className="border border-border bg-card"
      data-testid="panel-run-detail"
    >
      <RunHeader
        run={run}
        name={skillName(run.skillId) ?? run.skillId}
        fetching={q.isFetching}
        onRefresh={() => void q.refetch()}
      />
      <div className="space-y-3 p-4">
        <RunContext run={run} />
        <RunOutcome run={run} onRetryAsNew={onRetryAsNew} />
      </div>
    </article>
  );
}
