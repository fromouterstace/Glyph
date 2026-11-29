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
  text: z.string().max(6000),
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
  return parsed.signals.map((signal) => {
    const source = evidence.find((item) => item.id === signal.evidenceId);
    const url = source && publicEvidenceUrl(source.url);
    if (!source || !url || !source.text.includes(signal.quote))
      throw new Error('unsupported_research_evidence');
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
    };
  });
}

export const researchNotice =
  'Public evidence analyzed by Claude; findings are hypotheses, not verified buying intent. Observation dates are not publication dates. Social access, competitor adoption, full technology stacks and private campaign metrics may be unavailable. No Salesforce updates or emails are sent. Last 10 successful checks are shown; stored history is retained.';

export class ResearchError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
