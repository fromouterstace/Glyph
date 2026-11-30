import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  getGetCompanyResearchQueryKey,
  useGetCompanyResearch,
  useRequestCompanyResearch,
  useUpdateCompanyMonitoring,
  type CompanyResearch,
  type CompanyResearchSignal,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText, stamp } from '@/lib/glyph';

const CATEGORY: Record<CompanyResearchSignal['category'], string> = {
  launch: 'Launch',
  hiring: 'Hiring',
  creative_demand: 'Creative demand',
  competitor: 'Competitor mention',
  ai_evaluation: 'AI evaluation',
  technology: 'Technology',
};
const CONF: Record<CompanyResearchSignal['confidence'], string> = {
  high: 'border-accent-foreground/30 bg-accent text-accent-foreground',
  medium: 'border-border bg-secondary text-secondary-foreground',
  low: 'border-border text-muted-foreground',
};
const BTN =
  'rounded-sm border border-border px-2 py-1 text-xs hover:border-foreground/40 disabled:opacity-40';
const PRIMARY =
  'inline-flex items-center gap-1 rounded-sm bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-40';

/** HTTPS only, no embedded credentials (matches backend validation). */
export function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

type Pending = 'refresh' | 'monitor' | null;

function useResearchController(domain: string, accountLocked: boolean) {
  const qc = useQueryClient();
  const key = getGetCompanyResearchQueryKey(domain);
  const [pending, setPending] = useState<Pending>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const q = useGetCompanyResearch(domain, {
    query: { queryKey: key, refetchInterval: 5000 },
  });
  const mutation = {
    onSuccess: () => {
      setPending(null);
      setActionError(null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e: unknown) => setActionError(errorText(e)),
  };
  const req = useRequestCompanyResearch({ mutation });
  const mon = useUpdateCompanyMonitoring({ mutation });
  const r = q.data;
  const busy = r?.status === 'queued' || r?.status === 'running';
  const confirm = () => {
    setActionError(null);
    if (pending === 'refresh')
      req.mutate({ domain, data: { confirmed: true } });
    else if (pending === 'monitor')
      mon.mutate({ domain, data: { enabled: true } });
  };
  return {
    q,
    r,
    busy,
    readOnly: accountLocked || !r?.canEdit,
    pending,
    setPending,
    actionError,
    confirm,
    disableMonitoring: () => mon.mutate({ domain, data: { enabled: false } }),
    mutating: req.isPending || mon.isPending,
  };
}
type Ctl = ReturnType<typeof useResearchController>;

function SourceLink({ s, id }: { s: CompanyResearchSignal; id: string }) {
  const href = safeHref(s.sourceUrl);
  if (!href)
    return (
      <span className="text-xs text-muted-foreground">
        Source link unavailable
      </span>
    );
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={`link-source-${id}`}
      className="inline-flex max-w-full items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
    >
      <span className="truncate">{s.sourceTitle || href}</span>
      <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}

const TAG = 'rounded-sm border px-1.5 py-0.5';

/** Legacy signals (no verification field) stay labeled as search text only. */
export function Provenance({
  s,
  id,
}: {
  s: CompanyResearchSignal;
  id: string;
}) {
  if (s.verification === 'provider_reported')
    return (
      <span
        className={`${TAG} border-dashed border-border text-muted-foreground`}
        data-testid={`text-verification-${id}`}
      >
        Reported by Apollo, not independently page verified
      </span>
    );
  if (s.verification !== 'page_verified')
    return (
      <span
        className={`${TAG} border-dashed border-border text-muted-foreground`}
        data-testid={`text-verification-${id}`}
      >
        Search text only, not page verified
      </span>
    );
  const official = s.sourceKind === 'official';
  return (
    <>
      <span
        className={`${TAG} border-primary/30 text-primary`}
        data-testid={`text-verification-${id}`}
      >
        Page retrieved{s.verifiedAt ? ` ${stamp(s.verifiedAt)}` : ''}
      </span>
      <span
        className={`${TAG} border-border text-muted-foreground`}
        data-testid={`text-source-kind-${id}`}
      >
        {official ? 'Official company source' : 'Third-party source'}
      </span>
    </>
  );
}

function HiringTag({ s, id }: { s: CompanyResearchSignal; id: string }) {
  if (s.category !== 'hiring') return null;
  const listed = s.hiringStatus === 'official_listing';
  return (
    <span
      className={`${TAG} border-border text-muted-foreground`}
      data-testid={`text-hiring-status-${id}`}
    >
      {listed
        ? 'Listed on official careers page when retrieved; may since be filled'
        : 'Opening not confirmed as current'}
    </span>
  );
}

function SignalItem({ s, id }: { s: CompanyResearchSignal; id: string }) {
  return (
    <li className="space-y-1.5 px-4 py-3" data-testid={`signal-${id}`}>
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
        <span className="text-primary">{CATEGORY[s.category]}</span>
        <span
          className={`rounded-sm border px-1.5 py-0.5 ${CONF[s.confidence]}`}
          data-testid={`text-confidence-${id}`}
        >
          {s.confidence} model confidence
        </span>
        <Provenance s={s} id={id} />
        <HiringTag s={s} id={id} />
        <span className="text-muted-foreground">
          observed {stamp(s.observedAt)}
        </span>
      </div>
      <p className="text-sm leading-snug">{s.summary}</p>
      {s.quote && (
        <blockquote className="border-l-2 border-primary/40 pl-2.5 text-xs italic text-muted-foreground">
          {s.quote}
        </blockquote>
      )}
      <SourceLink s={s} id={id} />
    </li>
  );
}

function HeaderActions({ ctl }: { ctl: Ctl }) {
  const { r, busy, readOnly } = ctl;
  if (!r) return null;
  const canMonitor = !readOnly;
  return (
    <span className="flex items-center gap-2">
      {canMonitor && r.enabled && (
        <button
          onClick={ctl.disableMonitoring}
          disabled={ctl.mutating}
          data-testid="button-disable-monitoring"
          className={BTN}
        >
          Stop daily
        </button>
      )}
      {canMonitor && !r.enabled && (
        <button
          onClick={() => ctl.setPending('monitor')}
          data-testid="button-enable-monitoring"
          className={BTN}
        >
          Monitor daily
        </button>
      )}
      <button
        onClick={() => ctl.setPending('refresh')}
        disabled={busy || readOnly || ctl.mutating}
        title={
          readOnly
            ? 'Read-only'
            : busy
              ? 'Research in progress'
              : 'Research now'
        }
        data-testid="button-request-research"
        className={PRIMARY}
      >
        <RefreshCw className={`size-3 ${busy ? 'animate-spin' : ''}`} />
        {busy ? 'Researching' : 'Research'}
      </button>
    </span>
  );
}

function ConfirmBox({ ctl, domain }: { ctl: Ctl; domain: string }) {
  if (!ctl.pending) return null;
  const monitor = ctl.pending === 'monitor';
  return (
    <div
      className="rise space-y-2 border-b border-border bg-secondary/50 px-4 py-3 text-xs"
      data-testid="confirm-research"
    >
      <p className="font-medium">
        {monitor ? 'Enable daily monitoring?' : 'Run research now?'}
      </p>
      <p className="text-muted-foreground">
        This sends {domain} and public evidence to Claude (with native web
        search) and Apollo. Usage is billed in AI, web search and Apollo credits
        {monitor ? ' on every daily run' : ''}. Findings are shared with all
        signed-in users. Nothing is emailed and no CRM records are written.
        {!monitor &&
          ' When you have saved offering context in Anthropic SDR, this manual request may also use AI credits to create a private three-email draft. It never approves or enrolls recipients.'}
      </p>
      <div className="flex gap-2">
        <button
          onClick={ctl.confirm}
          disabled={ctl.mutating}
          data-testid="button-confirm-research"
          className={PRIMARY}
        >
          Confirm
        </button>
        <button
          onClick={() => ctl.setPending(null)}
          data-testid="button-cancel-research"
          className={BTN}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function StatusStrip({ r, busy }: { r: CompanyResearch; busy: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 font-mono text-[11px] text-muted-foreground">
      <span
        data-testid="text-research-status"
        className="inline-flex items-center gap-1.5"
      >
        {busy && (
          <span className="relative inline-flex size-1.5">
            <span className="pulse-ring absolute inset-0 rounded-full bg-primary" />
            <span className="relative size-1.5 rounded-full bg-primary" />
          </span>
        )}
        {r.status}
      </span>
      <span data-testid="text-research-checked">
        Last checked {r.updatedAt ? stamp(r.updatedAt) : 'never'}
      </span>
      <span data-testid="text-research-monitoring">
        Daily monitoring {r.enabled ? 'on' : 'off'}
      </span>
    </div>
  );
}

function SignalList({ r, busy }: { r: CompanyResearch; busy: boolean }) {
  if (!r.signals.length)
    return (
      <p
        className="px-4 py-5 text-sm text-muted-foreground"
        data-testid="research-empty"
      >
        {busy
          ? 'Research is in progress. Findings appear here once their sources are retrieved.'
          : 'No sourced signals yet. Nothing is shown without a public source.'}
      </p>
    );
  return (
    <ul className="divide-y divide-border">
      {r.signals.map((s, i) => (
        <SignalItem key={`${s.sourceUrl}-${i}`} s={s} id={String(i)} />
      ))}
    </ul>
  );
}

function History({ r }: { r: CompanyResearch }) {
  const [open, setOpen] = useState(false);
  if (!r.history.length) return null;
  return (
    <div className="border-t border-border">
      <button
        onClick={() => setOpen((v) => !v)}
        data-testid="button-toggle-history"
        aria-expanded={open}
        className="w-full px-4 py-2 text-left font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
      >
        {open ? 'Hide' : 'Show'} history ({r.history.length})
      </button>
      {open && (
        <ol className="divide-y divide-border bg-secondary/30">
          {r.history.map((h, hi) => (
            <li key={h.completedAt} data-testid={`history-${hi}`}>
              <div className="px-4 pt-2 font-mono text-[10px] text-muted-foreground">
                Completed {stamp(h.completedAt)} · {h.signals.length} signals ·
                past snapshot, not re-verified
              </div>
              <ul>
                {h.signals.map((s, i) => (
                  <SignalItem key={i} s={s} id={`h${hi}-${i}`} />
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ResearchContent({ r, busy }: { r: CompanyResearch; busy: boolean }) {
  return (
    <>
      <StatusStrip r={r} busy={busy} />
      {r.status === 'failed' && r.error && (
        <p
          role="alert"
          data-testid="text-research-failed"
          className="border-b border-border px-4 py-2 text-xs text-destructive"
        >
          {r.error}
        </p>
      )}
      <SignalList r={r} busy={busy} />
      <History r={r} />
    </>
  );
}

function ResearchBody({ ctl }: { ctl: Ctl }) {
  const { q, r } = ctl;
  if (q.isLoading)
    return (
      <div className="space-y-2 p-4" data-testid="research-loading">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-16" />
      </div>
    );
  if (q.isError || !r)
    return (
      <div
        className="space-y-2 p-4 text-sm"
        role="alert"
        data-testid="research-error"
      >
        <p className="text-destructive">{errorText(q.error)}</p>
        <button
          onClick={() => void q.refetch()}
          data-testid="button-retry-research"
          className={BTN}
        >
          Retry
        </button>
      </div>
    );
  return <ResearchContent r={r} busy={ctl.busy} />;
}

function Caveat({ notice }: { notice?: string }) {
  return (
    <div
      className="space-y-1 border-t border-border px-4 py-2.5 text-[11px] leading-relaxed text-muted-foreground"
      data-testid="text-research-caveat"
    >
      {notice && <p>{notice}</p>}
      <p>
        Observed dates are when Glyph saw a source, not when it was published.
        Social access, tech stack, and private campaign performance may be
        unavailable. A mention of a competitor is not proof they use it.
        Internal case studies are excluded.
      </p>
      <p>
        Research uses Claude with native web search and Apollo. Apollo data is
        provider reported and is not independently verified against a page.
        Earlier findings keep the labels they were recorded with.
      </p>
      <p>
        Confidence is the model's own rating, not a certification that a claim
        is true. Page retrieved means Glyph fetched the cited page; it does not
        mean the statement was independently fact-checked.
      </p>
    </div>
  );
}

export function CompanyResearchPanel({
  domain,
  accountLocked,
}: {
  domain: string;
  accountLocked: boolean;
}) {
  const ctl = useResearchController(domain, accountLocked);
  return (
    <section
      className="border border-border bg-card"
      data-testid="panel-company-research"
    >
      <h2 className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <span className="font-display text-lg font-bold">Public signals</span>
        <HeaderActions ctl={ctl} />
      </h2>
      <ConfirmBox ctl={ctl} domain={domain} />
      {ctl.actionError && (
        <p
          role="alert"
          data-testid="text-research-action-error"
          className="border-b border-border px-4 py-2 text-xs text-destructive"
        >
          {ctl.actionError}
        </p>
      )}
      <ResearchBody ctl={ctl} />
      <Caveat notice={ctl.r?.notice} />
    </section>
  );
}
