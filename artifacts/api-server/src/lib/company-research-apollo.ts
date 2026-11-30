import { ReplitConnectors } from '@replit/connectors-sdk';
import { z } from 'zod/v4';
import { businessDomain } from './company-policy';
import {
  publicEvidenceUrl,
  type ResearchEvidence,
} from './company-research-policy';
import { sourceJson } from './company-research-pages';

const organizationSchema = z.object({
  id: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
  name: z.string().max(300),
  primary_domain: z.string().nullish(),
  short_description: z.string().nullish(),
  industry: z.string().nullish(),
  technology_names: z.array(z.string()).nullish(),
});

async function apolloRead(path: string, signal: AbortSignal, method = 'GET') {
  const response = await new ReplitConnectors().createProxyFetch(
    'apollo-oauth',
  )(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: '{}' } : {}),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (!response.ok) throw new Error(`research_apollo_${response.status}`);
  return sourceJson(response);
}

function organizationEvidence(
  organization: z.infer<typeof organizationSchema>,
  domain: string,
): ResearchEvidence {
  const facts = {
    attribution:
      'Apollo company enrichment; independently unverified provider report, not a fetched company page.',
    name: organization.name,
    domain,
    description: organization.short_description?.slice(0, 6000) ?? '',
    industry: organization.industry?.slice(0, 300) ?? '',
    technologies: (organization.technology_names ?? [])
      .slice(0, 60)
      .map((s) => s.slice(0, 100)),
    caution:
      'Reported technologies do not prove current internal adoption, dissatisfaction or buying intent.',
  };
  return {
    id: 'apollo-company',
    url: `https://api.apollo.io/api/v1/organizations/enrich?domain=${encodeURIComponent(domain)}`,
    title: 'Apollo company enrichment (authenticated provider response)',
    text: JSON.stringify(facts, null, 2).slice(0, 12000),
    verification: 'provider_reported',
    sourceKind: 'apollo',
    verifiedAt: new Date().toISOString(),
    hiringStatus: 'unconfirmed',
  };
}

const jobsSchema = z.object({
  organization_job_postings: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        posted_at: z.string().nullish(),
        last_seen_at: z.string().nullish(),
      }),
    )
    .max(20),
});
const newsSchema = z.object({
  news_articles: z.array(z.object({ url: z.string() })).max(25),
});

export async function apolloCompanyEvidence(
  domain: string,
  signal: AbortSignal,
) {
  if (businessDomain(domain) !== domain)
    throw new Error('research_invalid_domain');
  const raw = z
    .object({ organization: organizationSchema.nullish() })
    .parse(
      await apolloRead(
        `/v1/organizations/enrich?domain=${encodeURIComponent(domain)}`,
        signal,
      ),
    );
  const organization = raw.organization;
  if (!organization)
    return { evidence: [] as ResearchEvidence[], urls: [] as string[] };
  if (
    organization.primary_domain?.toLowerCase().replace(/^www\./, '') !==
    domain.replace(/^www\./, '')
  )
    throw new Error('research_apollo_identity_mismatch');
  const evidence = [organizationEvidence(organization, domain)];
  if (!organization.id) return { evidence, urls: [] as string[] };
  const id = organization.id;
  const jobs = jobsSchema.parse(
    await apolloRead(
      `/v1/organizations/${id}/job_postings?per_page=3&page=1`,
      signal,
    ),
  );
  const news = newsSchema.parse(
    await apolloRead(
      `/v1/news_articles/search?organization_ids%5B%5D=${id}&per_page=3&page=1`,
      signal,
      'POST',
    ),
  );
  const urls = [
    ...jobs.organization_job_postings.map((j) => j.url),
    ...news.news_articles.map((n) => n.url),
  ]
    .map(publicEvidenceUrl)
    .filter((url): url is string => !!url)
    .slice(0, 6);
  return { evidence, urls };
}
