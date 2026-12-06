import { ArrowUpRight } from 'lucide-react';
import type {
  CompanyResearchAd,
  CompanyResearchAdPlatform,
} from '@workspace/api-client-react';
import { safeHref } from '@/components/contact-profile';

const PLATFORM: Record<CompanyResearchAdPlatform['platform'], string> = {
  google: 'Google Ads Transparency',
  meta: 'Meta Ad Library',
};
const PSTATUS: Record<CompanyResearchAdPlatform['status'], string> = {
  active_ads_found: 'Active ads found',
  no_active_ads_found: 'No active ads found',
  unable_to_verify: 'Unable to verify',
};
const PTONE: Record<CompanyResearchAdPlatform['status'], string> = {
  active_ads_found: 'border-primary text-primary',
  no_active_ads_found: 'border-border text-muted-foreground',
  unable_to_verify: 'border-dashed border-amber-600 text-amber-700',
};

function day(iso?: string) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function AdRow({ ad, id }: { ad: CompanyResearchAd; id: string }) {
  const href = safeHref(ad.url);
  const first = day(ad.firstShownAt);
  const last = day(ad.lastShownAt);
  return (
    <li data-testid={`row-ad-${id}`} className="space-y-0.5 px-3 py-2">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`link-ad-${id}`}
          className="inline-flex items-start gap-1 text-sm font-medium underline-offset-4 hover:text-primary hover:underline"
        >
          <span className="line-clamp-2">{ad.title}</span>
          <ArrowUpRight className="mt-0.5 size-3 shrink-0" />
        </a>
      ) : (
        <span className="text-sm font-medium">{ad.title}</span>
      )}
      <span className="flex flex-wrap gap-x-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        <span>{ad.status}</span>
        {ad.format && <span>{ad.format}</span>}
        {ad.adId && <span>id {ad.adId}</span>}
        {(first || last) && (
          <span>
            {first ?? '?'} to {last ?? '?'}
          </span>
        )}
        {ad.featured && ad.needsImprovement && (
          <span className="text-primary">
            also in {id.includes('-f-') ? 'review' : 'featured'}
          </span>
        )}
      </span>
    </li>
  );
}

function AdGroup({
  title,
  ads,
  prefix,
}: {
  title: string;
  ads: CompanyResearchAd[];
  prefix: string;
}) {
  if (!ads.length) return null;
  return (
    <div>
      <div className="border-t border-border bg-secondary/40 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
        {title}
      </div>
      <ul className="divide-y divide-border">
        {ads.map((a, i) => (
          <AdRow key={`${a.url}-${i}`} ad={a} id={`${prefix}-${i}`} />
        ))}
      </ul>
    </div>
  );
}

export function AdPlatformCard({
  data: p,
}: {
  data: CompanyResearchAdPlatform;
}) {
  const lib = safeHref(p.libraryUrl);
  const featured = p.ads.filter((a) => a.featured);
  const review = p.ads.filter((a) => a.needsImprovement);
  const other = p.ads.filter((a) => !a.featured && !a.needsImprovement);
  return (
    <div
      className="border border-border"
      data-testid={`card-ads-${p.platform}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0">
          <div className="font-display text-sm font-bold">
            {PLATFORM[p.platform]}
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">
            Market {p.market}
            {p.advertiserName && <> · {p.advertiserName}</>}
          </div>
        </div>
        <span
          data-testid={`status-ads-${p.platform}`}
          className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${PTONE[p.status]}`}
        >
          {PSTATUS[p.status]}
        </span>
      </div>
      {lib && (
        <a
          href={lib}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`link-ad-library-${p.platform}`}
          className="mx-3 mb-2 inline-flex items-center gap-0.5 font-mono text-[10px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
        >
          Open library listing <ArrowUpRight className="size-3" />
        </a>
      )}
      <AdGroup
        title="Featured examples"
        ads={featured}
        prefix={`${p.platform}-f`}
      />
      <AdGroup
        title="Review candidates"
        ads={review}
        prefix={`${p.platform}-r`}
      />
      <AdGroup
        title="Other listed ads"
        ads={other}
        prefix={`${p.platform}-o`}
      />
    </div>
  );
}
