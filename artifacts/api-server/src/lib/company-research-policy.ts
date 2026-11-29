import { z } from 'zod/v4';
import { isIP } from 'node:net';

export const signalCategories = [
  'launch',
  'hiring',
  'creative_demand',
  'competitor',
  'ai_evaluation',
  'technology',
] as const;
export const evidenceSchema = z.object({
  id: z.string().max(20),
  url: z.string().max(2048),
  title: z.string().max(300),
  text: z.string().max(12000),
  verification: z.literal('page_verified').optional(),
  sourceKind: z.enum(['official', 'third_party']).optional(),
  verifiedAt: z.string().optional(),
  hiringStatus: z.enum(['official_listing', 'unconfirmed']).optional(),
});
export type ResearchEvidence = z.infer<typeof evidenceSchema>;
export const modelSignalSchema = z
  .object({
    category: z.enum(signalCategories),
    summary: z.string().min(1).max(600),
    confidence: z.enum(['low', 'medium', 'high']),
    evidenceId: z.string().max(20),
    quote: z.string().min(20).max(500),
  })
  .strict();
export const researchOutputSchema = z
  .object({
    signals: z.array(modelSignalSchema).max(12),
  })
  .strict();

/** Used for displayed evidence only. Glyph never directly fetches these URLs. */
export function publicEvidenceUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port)
      return null;
    const host = url.hostname.toLowerCase();
    if (
      !host.includes('.') ||
      isIP(host) ||
      host.startsWith('[') ||
      /(?:^|\.)(?:localhost|local|internal|invalid|test|example|onion)$/.test(
        host,
      )
    )
      return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

export function researchSignals(
  output: unknown,
  evidence: ResearchEvidence[],
  observedAt = new Date().toISOString(),
) {
  const parsed = researchOutputSchema.parse(output);
  const unique = new Set<string>();
  return parsed.signals
    .map((signal) => {
      const source = evidence.find((item) => item.id === signal.evidenceId);
      const url = source && publicEvidenceUrl(source.url);
      if (!source || !url || !source.text.includes(signal.quote))
        throw new Error('unsupported_research_evidence');
      if (source.verification !== 'page_verified')
        throw new Error('unsupported_unverified_page');
      validateHiring(signal, source);
      // A source mention is never proof of adoption or a private metric.
      if (/\b(?:CAC|ROAS|CPI|ad spend|conversion rate)\b/i.test(signal.summary))
        throw new Error('unsupported_private_metric');
      const key = `${signal.category}:${url}`;
      if (unique.has(key)) throw new Error('duplicate_research_signal');
      unique.add(key);
      return {
        category: signal.category,
        summary: signal.summary,
        confidence: signal.confidence,
        sourceUrl: url,
        sourceTitle: source.title,
        quote: signal.quote,
        observedAt,
        verification: source.verification,
        sourceKind: source.sourceKind ?? 'third_party',
        verifiedAt: source.verifiedAt ?? observedAt,
        ...(signal.category === 'hiring'
          ? { hiringStatus: source.hiringStatus ?? 'unconfirmed' }
          : {}),
      };
    })
    .filter(isReadinessSignal);
}

/** Quote attribution is necessary but does not establish an event or vendor. */
export function isReadinessSignal(signal: { category: string; quote: string }) {
  if (signal.category === 'competitor') return namesCompetitor(signal.quote);
  if (signal.category !== 'launch') return true;
  // Generic duties ("as the company launches") and existing regional coverage
  // are not announcements. Prefer omission to inferring a launch from context.
  return (
    !/\b(?:if|as needed|as required|responsibilities|you will)\b/i.test(
      signal.quote,
    ) &&
    /\b(?:launched|released|unveiled|introduced|announced|announces|expanded|entered|opened)\b/i.test(
      signal.quote,
    )
  );
}

function namesCompetitor(quote: string) {
  return (
    /\b(?:AdAmigo(?:\.ai)?|AdCreative(?:\.ai)?|Arcads|Creatify|Madgicx|Zeely|Peec|Scrunch|Athena\s?HQ|Gumloop|Lindy|Make\.com|n8n|Relevance\s?AI|Zapier)\b/i.test(
      quote,
    ) ||
    (/\bProfound\b/.test(quote) &&
      /\b(?:AI|AEO|search|vendor|platform|tool)\b/i.test(quote))
  );
}

function validateHiring(
  signal: z.infer<typeof modelSignalSchema>,
  source: ResearchEvidence,
) {
  if (
    signal.category === 'hiring' &&
    source.hiringStatus !== 'official_listing' &&
    /\b(?:currently hiring|is hiring|are hiring|open position|open role|actively seeking)\b/i.test(
      signal.summary,
    )
  )
    throw new Error('unsupported_current_hiring');
}

export const researchNotice =
  'New findings quote retrieved pages, not just search snippets. Page retrieval verifies attribution, not every claim or buying intent. Competitor findings require a named tracked vendor in the quote; launches require an explicit event, not routine duties or existing regional coverage. These filters apply to current and historical views without deleting stored history. Official listings can change; undated and third-party hiring remains unconfirmed. Legacy findings are not page-verified. Observation dates are not publication dates. Social access, competitor adoption, full technology stacks and private campaign metrics may be unavailable. No Salesforce updates or emails are sent. Last 10 successful checks are shown; stored history is retained.';

export class ResearchError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
