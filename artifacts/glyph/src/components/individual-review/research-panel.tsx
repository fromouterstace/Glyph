import { ArrowUpRight, Globe } from 'lucide-react';
import type { IndividualDraft } from '@workspace/api-client-react';
import { safeHttps, fullName, zoneLabel } from '@/lib/individual-sequences';
import { stamp } from '@/lib/glyph';

export function ResearchPanel({ draft }: { draft: IndividualDraft }) {
  return (
    <section
      className="border border-border bg-card p-4"
      data-testid="section-research"
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        Research Claude retained
      </div>
      <p
        className="mt-2 whitespace-pre-wrap text-sm leading-relaxed"
        data-testid="text-research-summary"
      >
        {draft.researchSummary || 'No research summary was submitted.'}
      </p>
      {draft.researchSources.length > 0 && (
        <ul className="mt-3 space-y-1">
          {draft.researchSources.map((source, index) => {
            const href = safeHttps(source);
            return (
              <li key={index} className="truncate font-mono text-[11px]">
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    referrerPolicy="no-referrer"
                    data-testid={`link-source-${index}`}
                    className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                  >
                    {href} <ArrowUpRight className="size-3" />
                  </a>
                ) : (
                  <span
                    className="text-muted-foreground"
                    data-testid={`text-source-${index}`}
                  >
                    {source} (not linked: only HTTPS sources open)
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ReviewHeader({
  draft,
  batchStatus,
  revision,
}: {
  draft: IndividualDraft;
  batchStatus: string;
  revision: number;
}) {
  const fallback = draft.timeZoneSource === 'fallback';
  return (
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
          {draft.batchName} · {draft.company || 'No company'} / Lead{' '}
          {draft.leadId}
        </div>
        <h2
          className="font-display mt-1 text-2xl font-extrabold"
          data-testid="text-lead-name"
        >
          {fullName(draft)}
        </h2>
        <div
          className="font-mono text-xs text-muted-foreground"
          data-testid="text-lead-email"
        >
          {draft.email}
        </div>
      </div>
      <div className="space-y-1 text-right text-xs">
        <div
          className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 font-mono text-[11px] ${
            fallback
              ? 'bg-[hsl(40_70%_52%/0.16)] text-[hsl(32_70%_30%)]'
              : 'bg-accent text-accent-foreground'
          }`}
          data-testid="text-timezone"
        >
          <Globe className="size-3" /> {zoneLabel(draft)}
        </div>
        {fallback && (
          <div className="text-muted-foreground">
            Salesforce had no time zone for this lead.
          </div>
        )}
        <div className="font-mono text-[11px] text-muted-foreground">
          rev {revision} / batch {batchStatus} / {stamp(draft.createdAt)}
        </div>
      </div>
    </header>
  );
}
