import type { ReactNode } from 'react';
import type {
  CompanyResearchJob,
  CompanyResearchResult,
} from '@workspace/api-client-react';
import { Caveat, ErrorState } from '@/components/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText, stamp } from '@/lib/glyph';
import { useCompanyResearch } from '@/components/company-research-hooks';
import { AdPlatformCard } from '@/components/company-research-ads';
import {
  CheckLegend,
  TechnologyList,
  WebsitePlatformChecks,
} from '@/components/company-research-checks';

const JOB_TEXT: Record<CompanyResearchJob['status'], string> = {
  observed: 'Baselined, not researched',
  pending: 'Queued for the worker',
  claimed: 'Worker is researching',
  completed: 'Completed',
  failed: 'Failed',
};

function Sub({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </div>
  );
}

function JobLine({ job }: { job: CompanyResearchJob }) {
  return (
    <div
      className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground"
      data-testid="text-research-job"
    >
      <span data-testid="status-research-job" className="text-foreground">
        {JOB_TEXT[job.status]}
      </span>
      <span>attempts {job.attempts}</span>
      {job.status === 'claimed' && job.claimExpiresAt && (
        <span>claim expires {stamp(job.claimExpiresAt)}</span>
      )}
      {job.failureCode && (
        <span className="text-destructive" data-testid="text-research-failure">
          {job.failureCode}
        </span>
      )}
      <span>updated {stamp(job.updatedAt)}</span>
    </div>
  );
}

function Findings({
  result,
  completedAt,
}: {
  result: CompanyResearchResult;
  completedAt: string | null;
}) {
  return (
    <div className="space-y-5" data-testid="section-research-findings">
      <p
        className="font-mono text-[11px] text-muted-foreground"
        data-testid="text-research-checked"
      >
        Agent-reported · checked {stamp(result.checkedAt)}
        {completedAt && <> · recorded {stamp(completedAt)}</>} · read-only
      </p>
      <Sub title="Ad libraries">
        <div className="grid gap-3 xl:grid-cols-2">
          {result.adPlatforms.map((p) => (
            <AdPlatformCard key={p.platform} data={p} />
          ))}
        </div>
      </Sub>
      <Sub title="Website platform" aside={<CheckLegend />}>
        <div className="border border-border">
          <WebsitePlatformChecks items={result.websitePlatforms} />
        </div>
      </Sub>
      <Sub title="Other technologies">
        <div className="border border-border">
          <TechnologyList items={result.technologies} />
        </div>
      </Sub>
      <Caveat>
        Findings are reported by the research agent from public ad libraries and
        the website pages the worker inspected on the date shown; Glyph has not
        independently verified them. Follow the evidence links to check. "Not
        detected" covers only those pages. A tracking pixel is not evidence of
        an active ad campaign. Featured ads and review candidates are creative
        selections, not proven performance winners or losers. Nothing here
        changes this company's saved website or social links.
      </Caveat>
    </div>
  );
}

type Hook = ReturnType<typeof useCompanyResearch>;

function queueState(hook: Hook) {
  const d = hook.research.data;
  const status = d?.job?.status;
  const done = !!d?.result;
  const active = status === 'pending' || status === 'claimed';
  const enabled = !!hook.settings.data?.enabled;
  let reason: string | undefined;
  if (hook.readOnly) reason = 'Read-only';
  else if (done) reason = 'Completed results are final';
  else if (active) reason = 'Already queued';
  else if (!enabled) reason = 'Enable research first';
  return {
    blocked: !!reason,
    reason,
    label: status === 'failed' ? 'Retry research' : 'Research',
  };
}

function EnableToggle({ hook }: { hook: Hook }) {
  const { settings, toggle, readOnly } = hook;
  return (
    <label className="inline-flex items-center gap-1.5 text-xs">
      <input
        type="checkbox"
        className="size-3.5 accent-[hsl(var(--primary))]"
        checked={!!settings.data?.enabled}
        disabled={readOnly || !settings.data || toggle.isPending}
        onChange={(e) => toggle.mutate({ data: { enabled: e.target.checked } })}
        data-testid="checkbox-research-enabled"
      />
      Auto-research new companies
    </label>
  );
}

function Controls({ hook }: { hook: Hook }) {
  const { request, companyId } = hook;
  const q = queueState(hook);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <EnableToggle hook={hook} />
      <button
        type="button"
        disabled={q.blocked || request.isPending}
        onClick={() => request.mutate({ companyId })}
        title={q.reason}
        data-testid="button-request-research"
        className="rounded-sm bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
      >
        {request.isPending ? 'Queueing' : q.label}
      </button>
    </div>
  );
}

function emptyText(job: CompanyResearchJob | null) {
  if (job?.status === 'failed')
    return 'The last attempt failed. You can retry it manually.';
  if (job)
    return 'No findings yet. Results appear here when the worker finishes.';
  return 'No research for this company. Existing companies are never backfilled automatically; use Research to queue it.';
}

function ResearchBody({ hook }: { hook: Hook }) {
  const { research } = hook;
  const d = research.data;
  if (research.isError)
    return (
      <ErrorState
        error={errorText(research.error)}
        onRetry={() => research.refetch()}
      />
    );
  if (!d)
    return (
      <div className="space-y-2" data-testid="state-research-loading">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-28" />
      </div>
    );
  if (d.result)
    return <Findings result={d.result} completedAt={d.completedAt} />;
  return (
    <p
      className="text-sm text-muted-foreground"
      data-testid="text-research-empty"
    >
      {emptyText(d.job)}
    </p>
  );
}

function WorkerNote({ baselineComplete }: { baselineComplete?: boolean }) {
  return (
    <p
      className="border-t border-dashed border-border pt-3 text-[11px] text-muted-foreground"
      data-testid="text-research-worker"
    >
      Glyph does not run the research itself. A Frevana worker must reconnect
      with the glyph:company:research permission and poll MCP to claim queued
      companies. While enabled, Glyph checks for new companies every five
      seconds and queues each company once, including imports and Salesforce
      sync. Existing companies are baselined when automation is enabled, not
      automatically researched.
      {baselineComplete === false &&
        ' Baseline scan has not completed yet.'}{' '}
      Disabling stops new claims; work already claimed may still finish.
    </p>
  );
}

export function CompanyResearchPanel({ companyId }: { companyId: string }) {
  const hook = useCompanyResearch(companyId);
  const { settings } = hook;
  const job = hook.research.data?.job;
  return (
    <section
      className="space-y-4 border border-border bg-card p-4"
      data-testid="section-company-research"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">
            Ads and website research
          </h2>
          <p className="text-[11px] text-muted-foreground">
            Agent-reported findings with linked evidence, shared with signed-in
            teammates. Not independently verified by Glyph.
          </p>
        </div>
        <Controls hook={hook} />
      </div>
      {settings.isError && (
        <p role="alert" className="text-xs text-destructive">
          {errorText(settings.error)}
        </p>
      )}
      {job && <JobLine job={job} />}
      <ResearchBody hook={hook} />
      <WorkerNote baselineComplete={settings.data?.baselineComplete} />
    </section>
  );
}
