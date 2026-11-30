import { ExternalLink } from 'lucide-react';
import type {
  SdrDraftSource,
  SdrOutreachDraft,
} from '@workspace/api-client-react';
import { KICKER } from '@/components/sdr-outreach-bits';
import { stamp } from '@/lib/glyph';
import { safeEvidenceUrl } from '@/lib/sdr-outreach';

export function VerificationTag({
  v,
  id,
}: {
  v: SdrDraftSource['verification'];
  id: string;
}) {
  const page = v === 'page_verified';
  return (
    <span
      data-testid={`text-evidence-verification-${id}`}
      className={
        page
          ? 'rounded-sm border border-primary/30 px-1.5 py-0.5 text-primary'
          : 'rounded-sm border border-dashed border-border px-1.5 py-0.5 text-muted-foreground'
      }
    >
      {page ? 'Page verified' : 'Provider reported (Apollo), not page verified'}
    </span>
  );
}

function Source({ s, id }: { s: SdrDraftSource; id: string }) {
  const href = safeEvidenceUrl(s.url);
  return (
    <li className="space-y-1 px-4 py-2" data-testid={`evidence-${id}`}>
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
        <VerificationTag v={s.verification} id={id} />
        <span className="text-muted-foreground">
          observed {stamp(s.observedAt)}
        </span>
      </div>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`link-evidence-${id}`}
          className="inline-flex max-w-full items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
        >
          <span className="truncate">{s.title || href}</span>
          <ExternalLink className="size-3 shrink-0" />
        </a>
      ) : (
        <span
          className="text-xs text-muted-foreground"
          data-testid={`text-evidence-unlinked-${id}`}
        >
          {s.title || 'Untitled source'} (link unavailable)
        </span>
      )}
    </li>
  );
}

export function SdrDraftEvidence({ d }: { d: SdrOutreachDraft }) {
  return (
    <details
      className="border-t border-border"
      data-testid="panel-draft-evidence"
    >
      <summary className="cursor-pointer px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground">
        Evidence ({d.sources.length}) and skills ({d.skillIds.length})
      </summary>
      <div className="px-4 pb-2">
        <span className={KICKER}>
          Skills loaded · rev {d.skillRevision.slice(0, 10)}
        </span>
        <ul
          className="mt-1 flex flex-wrap gap-1"
          data-testid="list-draft-skills"
        >
          {d.skillIds.map((s) => (
            <li
              key={s}
              className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px]"
            >
              {s}
            </li>
          ))}
        </ul>
      </div>
      {d.sources.length ? (
        <ul className="divide-y divide-border bg-secondary/30">
          {d.sources.map((s, i) => (
            <Source key={`${s.url}-${i}`} s={s} id={String(i)} />
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-3 text-xs text-muted-foreground">
          No sources recorded.
        </p>
      )}
      <p className="px-4 py-2 text-[11px] text-muted-foreground">
        Page verified means Glyph retrieved the cited page. Apollo data is
        reported by the provider and was not independently checked against a
        page.
      </p>
    </details>
  );
}
