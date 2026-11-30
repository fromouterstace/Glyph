import { Link } from 'wouter';
import { ArrowUpRight } from 'lucide-react';
import { draftHref, useSdrDraftList } from '@/components/sdr-draft-list';
import { DraftStatusTag } from '@/components/sdr-outreach-bits';
import { Skeleton } from '@/components/ui/skeleton';
import { ago, errorText } from '@/lib/glyph';

/** Owner's private automation drafts for this company; review happens in the SDR workspace. */
export function CompanySdrDrafts({ domain }: { domain: string }) {
  const q = useSdrDraftList(domain);
  let body;
  if (q.isLoading)
    body = (
      <div className="p-4">
        <Skeleton className="h-8" />
      </div>
    );
  else if (q.isError)
    body = (
      <p
        role="alert"
        className="px-4 py-3 text-xs text-destructive"
        data-testid="text-company-drafts-error"
      >
        {errorText(q.error)}{' '}
        <button
          onClick={() => void q.refetch()}
          className="underline"
          data-testid="button-retry-company-drafts"
        >
          Retry
        </button>
      </p>
    );
  else if (!q.data?.length)
    body = (
      <p
        className="px-4 py-3 text-sm text-muted-foreground"
        data-testid="text-company-drafts-empty"
      >
        No outreach draft for this company.{' '}
        <Link
          href="/anthropic-sdr?view=outreach"
          className="text-primary underline-offset-2 hover:underline"
          data-testid="link-sdr-automation"
        >
          Drafting settings
        </Link>
      </p>
    );
  else
    body = (
      <ul className="divide-y divide-border">
        {q.data.map((d) => (
          <li key={d.id}>
            <Link
              href={draftHref(d.id)}
              data-testid={`link-company-draft-${d.id}`}
              className="flex items-center gap-3 px-4 py-2.5 hover:bg-secondary/60"
            >
              <DraftStatusTag status={d.status} />
              <span className="font-mono text-[11px] text-muted-foreground">
                rev {d.revision} · {ago(d.updatedAt)}
              </span>
              <span className="ml-auto inline-flex items-center gap-1 text-xs text-primary">
                {d.status === 'enrolled' ? 'View' : 'Review'}{' '}
                <ArrowUpRight className="size-3" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  return (
    <section
      className="border border-border bg-card"
      data-testid="panel-company-sdr-drafts"
    >
      <h2 className="border-b border-border px-4 py-2.5 font-display text-lg font-bold">
        Your outreach drafts
      </h2>
      {body}
    </section>
  );
}
