import { z } from 'zod/v4';
import {
  publicEvidenceUrl,
  type ResearchEvidence,
} from './company-research-policy';
import {
  sourceRequest,
  officialHost,
  officialPageLinks,
  closedJobPage,
  companyPageAllowed,
} from './company-research-pages';

const searchResult = z.object({
  success: z.literal(true),
  data: z.object({
    web: z
      .array(z.object({ url: z.string() }))
      .max(100)
      .optional(),
  }),
});
const scrapedPage = z.object({
  success: z.literal(true),
  data: z.object({
    markdown: z.string().min(40),
    metadata: z
      .object({
        title: z.string().optional(),
        sourceURL: z.string().optional(),
        url: z.string().optional(),
        statusCode: z.number().optional(),
      })
      .optional(),
  }),
});

async function indexedUrls(domain: string, signal: AbortSignal) {
  try {
    const result = searchResult.parse(
      await sourceRequest(
        '/search',
        {
          query: `"${domain}"`,
          limit: 8,
          sources: ['web'],
        },
        signal,
      ),
    );
    return (result.data.web ?? []).map((item) => item.url);
  } catch {
    // Failure to search does not establish absence of facts on the official site.
    return [];
  }
}

async function verifiedPage(
  url: string,
  domain: string,
  official: boolean,
  signal: AbortSignal,
) {
  try {
    const { data } = scrapedPage.parse(
      await sourceRequest(
        '/scrape',
        {
          url,
          formats: ['markdown'],
          onlyMainContent: true,
          timeout: 10_000,
        },
        signal,
      ),
    );
    const metadata = data.metadata ?? {};
    const canonical = publicEvidenceUrl(
      metadata.url ?? metadata.sourceURL ?? url,
    );
    if (
      !canonical ||
      (metadata.statusCode ?? 200) >= 400 ||
      closedJobPage(data.markdown)
    )
      return null;
    return {
      url: canonical,
      text: data.markdown,
      title: (metadata.title ?? domain).slice(0, 300),
      official: trustedSource(canonical, url, domain, official),
    };
  } catch {
    return null;
  }
}

function trustedSource(
  canonical: string,
  url: string,
  domain: string,
  official: boolean,
) {
  return (
    official &&
    (officialHost(canonical, domain) ||
      new URL(canonical).hostname === new URL(url).hostname)
  );
}

function presentPage(
  page: NonNullable<Awaited<ReturnType<typeof verifiedPage>>>,
  id: string,
): ResearchEvidence {
  const officialListing =
    page.official &&
    /career|jobs|greenhouse|lever/i.test(page.url) &&
    /open roles|open positions|apply for this job|job application|apply now/i.test(
      page.text,
    );
  return {
    id,
    url: page.url,
    title: page.title,
    text: page.text.slice(0, 12_000),
    verification: 'page_verified',
    sourceKind: page.official ? 'official' : 'third_party',
    verifiedAt: new Date().toISOString(),
    hiringStatus: officialListing ? 'official_listing' : 'unconfirmed',
  };
}

export async function gatherCompanyEvidence(domain: string) {
  const signal = AbortSignal.timeout(90_000);
  const candidates = await indexedUrls(domain, signal);
  const queue = [
    { url: `https://${domain}/`, official: true },
    { url: `https://jobs.${domain}/`, official: true },
    { url: `https://${domain}/careers`, official: true },
  ];
  const visited = new Set<string>(),
    emitted = new Set<string>();
  const evidence: ResearchEvidence[] = [];
  for (let attempt = 0; attempt < 6 && queue.length; attempt++) {
    const candidate = queue.shift()!;
    const url = publicEvidenceUrl(candidate.url);
    if (!url || visited.has(url)) {
      attempt--;
      continue;
    }
    visited.add(url);
    const page = await verifiedPage(url, domain, candidate.official, signal);
    if (page && !emitted.has(page.url)) {
      emitted.add(page.url);
      if (companyPageAllowed(page.url, domain))
        evidence.push(presentPage(page, `e${evidence.length + 1}`));
      if (page.official && officialHost(page.url, domain))
        queue.unshift(
          ...officialPageLinks(page.text, page.url, domain).map((link) => ({
            url: link,
            official: true,
          })),
        );
    }
    // Always try the official site first; indexed snippets only supply candidate URLs.
    if (attempt === 0)
      queue.push(
        ...candidates.map((link) => ({
          url: link,
          official: officialHostIfSafe(link, domain),
        })),
      );
  }
  if (!evidence.length) throw new Error('research_no_verified_pages');
  return evidence;
}

function officialHostIfSafe(url: string, domain: string) {
  const safe = publicEvidenceUrl(url);
  return safe ? officialHost(safe, domain) : false;
}
