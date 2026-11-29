import { ReplitConnectors } from '@replit/connectors-sdk';
import { publicEvidenceUrl } from './company-research-policy';

export async function sourceJson(response: Response) {
  if (!response.ok || !response.body)
    throw new Error('research_source_unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 262_144) throw new Error('research_response_too_large');
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

export function sourceRequest(
  path: '/search' | '/scrape',
  body: unknown,
  signal: AbortSignal,
) {
  return new ReplitConnectors()
    .createProxyFetch('firecrawl')(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    })
    .then(sourceJson);
}

export function officialHost(url: string, domain: string) {
  const host = new URL(url).hostname;
  return host === domain || host.endsWith(`.${domain}`);
}

export function officialPageLinks(text: string, base: string, domain: string) {
  const links = new Set<string>();
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const url = resolvedLink(match[1], base);
    if (!url) continue;
    const host = new URL(url).hostname;
    if (
      (officialHost(url, domain) && companyNavigation(url)) ||
      [
        'job-boards.greenhouse.io',
        'boards.greenhouse.io',
        'jobs.lever.co',
      ].includes(host)
    )
      links.add(url);
  }
  return [...links]
    .sort(
      (a, b) => Number(/career|jobs/i.test(b)) - Number(/career|jobs/i.test(a)),
    )
    .slice(0, 4);
}

function companyNavigation(url: string) {
  const parsed = new URL(url);
  return (
    /^(?:jobs|careers)\./i.test(parsed.hostname) ||
    /^\/(?:[a-z]{2}\/)?(?:careers|jobs|news|blog|about)(?:\/|$)/i.test(
      parsed.pathname,
    )
  );
}

function resolvedLink(value: string, base: string) {
  try {
    return publicEvidenceUrl(new URL(value, base).href);
  } catch {
    return null;
  }
}

export function companyPageAllowed(url: string, domain: string) {
  const path = new URL(url).pathname;
  if (/^\/(?:projects|profile|discover|pledge)(?:\/|$)/i.test(path))
    return false;
  return (
    domain !== 'kickstarter.com' ||
    path !== '/' ||
    !['kickstarter.com', 'www.kickstarter.com'].includes(new URL(url).hostname)
  );
}

export function closedJobPage(text: string) {
  return /(?:this (?:job|position|vacancy) (?:is|has been) (?:closed|filled|removed)|no longer accepting applications|job (?:is )?no longer available|position has been filled)/i.test(
    text,
  );
}
