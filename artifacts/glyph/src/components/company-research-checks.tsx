import { ArrowUpRight, Check, Minus } from 'lucide-react';
import type {
  ResearchTechnology,
  ResearchWebsitePlatform,
  ResearchTechnologyStatus,
} from '@workspace/api-client-react';
import { safeHref } from '@/components/contact-profile';

const SITE_LABEL: Record<ResearchWebsitePlatform['name'], string> = {
  shopify: 'Shopify',
  wix: 'Wix',
  wordpress: 'WordPress',
  woocommerce: 'WooCommerce',
  webflow: 'Webflow',
  squarespace: 'Squarespace',
};

const STATUS_TEXT: Record<ResearchTechnologyStatus, string> = {
  detected: 'Detected',
  not_detected: 'Not detected on inspected pages',
  unable_to_verify: 'Unable to verify',
};

/** Read-only tri-state box: checked, empty, or dashed with a dash for unknown. */
export function StatusBox({ status }: { status: ResearchTechnologyStatus }) {
  const base =
    'inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border';
  if (status === 'detected')
    return (
      <span
        role="img"
        aria-label="Detected"
        className={`${base} border-primary bg-primary text-primary-foreground`}
      >
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  if (status === 'not_detected')
    return (
      <span
        role="img"
        aria-label="Not detected on inspected pages"
        className={`${base} border-foreground/40 bg-background`}
      />
    );
  return (
    <span
      role="img"
      aria-label="Unable to verify"
      className={`${base} border-dashed border-amber-600 bg-amber-100/60 text-amber-700`}
    >
      <Minus className="size-3" strokeWidth={3} />
    </span>
  );
}

export function EvidenceLinks({
  urls,
  testId,
}: {
  urls: string[];
  testId: string;
}) {
  const safe = urls.map(safeHref).filter((u): u is string => !!u);
  if (!safe.length) return null;
  return (
    <span className="flex flex-wrap gap-x-2 font-mono text-[10px]">
      {safe.map((u, i) => (
        <a
          key={u + i}
          href={u}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`link-evidence-${testId}-${i}`}
          className="inline-flex items-center gap-0.5 text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
        >
          source {i + 1}
          <ArrowUpRight className="size-3" />
        </a>
      ))}
    </span>
  );
}

export function WebsitePlatformChecks({
  items,
}: {
  items: ResearchWebsitePlatform[];
}) {
  return (
    <ul
      className="grid gap-px bg-border sm:grid-cols-2"
      data-testid="list-website-platforms"
    >
      {items.map((p) => (
        <li
          key={p.name}
          data-testid={`check-website-${p.name}`}
          data-status={p.status}
          className="flex items-start gap-2.5 bg-card px-3 py-2.5"
        >
          <StatusBox status={p.status} />
          <span className="min-w-0 space-y-0.5">
            <span className="block text-sm font-medium leading-none">
              {SITE_LABEL[p.name]}
            </span>
            <span className="block text-[11px] text-muted-foreground">
              {STATUS_TEXT[p.status]}
            </span>
            <EvidenceLinks urls={p.evidenceUrls} testId={p.name} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TechnologyList({ items }: { items: ResearchTechnology[] }) {
  if (!items.length)
    return (
      <p className="px-3 py-3 text-xs text-muted-foreground">
        No other technologies were reported.
      </p>
    );
  return (
    <ul className="divide-y divide-border" data-testid="list-technologies">
      {items.map((t, i) => (
        <li
          key={`${t.name}-${i}`}
          data-testid={`row-technology-${i}`}
          className="flex items-start gap-2.5 px-3 py-2"
        >
          <StatusBox status={t.status} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium">{t.name}</span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {t.category}
              </span>
            </span>
            <span className="block text-[11px] text-muted-foreground">
              {STATUS_TEXT[t.status]}
            </span>
            <EvidenceLinks urls={t.evidenceUrls} testId={`tech-${i}`} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function CheckLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <StatusBox status="detected" /> Detected
      </span>
      <span className="inline-flex items-center gap-1.5">
        <StatusBox status="not_detected" /> Not seen on inspected pages
      </span>
      <span className="inline-flex items-center gap-1.5">
        <StatusBox status="unable_to_verify" /> Unable to verify
      </span>
    </div>
  );
}
