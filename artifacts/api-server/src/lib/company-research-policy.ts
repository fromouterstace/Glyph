import { isIP } from 'node:net';
import { z } from 'zod';

export class CompanyResearchError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export const researchUrl = z
  .string()
  .url()
  .max(2048)
  .refine((raw) => {
    if (!URL.canParse(raw)) return false;
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      (!u.port || u.port === '443') &&
      u.hostname.includes('.') &&
      !isIP(u.hostname.replace(/^\[|\]$/g, '')) &&
      !/(^|\.)(localhost|local|internal|test|invalid)$/.test(u.hostname)
    );
  }, 'Use a public HTTPS evidence URL without credentials.');
const date = z.string().datetime({ offset: true });
const detection = z.enum(['detected', 'not_detected', 'unable_to_verify']);
const evidence = z.array(researchUrl).max(5);
const platformNames = [
  'shopify',
  'wix',
  'wordpress',
  'woocommerce',
  'webflow',
  'squarespace',
] as const;
const websitePlatform = z
  .object({
    name: z.enum(platformNames),
    status: detection,
    evidenceUrls: evidence,
  })
  .strict();
const technology = z
  .object({
    name: z.string().trim().min(1).max(100),
    category: z.enum([
      'platform',
      'framework',
      'commerce',
      'analytics',
      'advertising',
      'crm',
      'support',
      'other',
    ]),
    status: detection,
    evidenceUrls: evidence,
  })
  .strict();
const ad = z
  .object({
    url: researchUrl,
    adId: z.string().max(160).optional(),
    title: z.string().trim().min(1).max(240),
    format: z.string().max(80).optional(),
    status: z.enum(['active', 'inactive', 'unknown']),
    firstShownAt: date.optional(),
    lastShownAt: date.optional(),
    featured: z.boolean(),
    needsImprovement: z.boolean(),
  })
  .strict();
const adPlatform = z
  .object({
    platform: z.enum(['google', 'meta']),
    status: z.enum([
      'active_ads_found',
      'no_active_ads_found',
      'unable_to_verify',
    ]),
    market: z.string().trim().min(1).max(80),
    advertiserName: z.string().max(200).optional(),
    libraryUrl: researchUrl.optional(),
    ads: z.array(ad).max(6),
  })
  .strict();

export function isResearchAdUrl(raw: string, platform: 'google' | 'meta') {
  if (!URL.canParse(raw)) return false;
  const u = new URL(raw);
  if (platform === 'meta')
    return (
      ['facebook.com', 'www.facebook.com'].includes(u.hostname) &&
      /^\/ads\/library\/?$/.test(u.pathname) &&
      /^\d+$/.test(u.searchParams.get('id') ?? '')
    );
  return (
    u.hostname === 'adstransparency.google.com' &&
    /^\/advertiser\/[A-Za-z0-9_-]+\/creative\/[A-Za-z0-9_-]+\/?$/.test(
      u.pathname,
    )
  );
}

const resultBase = z
  .object({
    checkedAt: date,
    adPlatforms: z.array(adPlatform).length(2),
    websitePlatforms: z.array(websitePlatform).length(6),
    technologies: z.array(technology).max(40),
  })
  .strict();
type Issue = (message: string) => void;
function validateAd(
  item: z.infer<typeof ad>,
  platform: 'google' | 'meta',
  urls: Set<string>,
  issue: Issue,
) {
  if (!isResearchAdUrl(item.url, platform)) {
    issue('Each ad needs its own matching platform library link.');
    return;
  }
  const u = new URL(item.url);
  const key =
    platform === 'meta'
      ? `meta:${u.searchParams.get('id')}`
      : `google:${u.pathname}`;
  if (urls.has(key)) issue('Duplicate ad links are not allowed.');
  urls.add(key);
  if (!item.featured && !item.needsImprovement)
    issue('Each ad must belong to a requested group.');
  if (
    item.firstShownAt &&
    item.lastShownAt &&
    Date.parse(item.firstShownAt) > Date.parse(item.lastShownAt)
  )
    issue('Ad activity dates must be chronological.');
}
function validateAdPlatform(
  platform: z.infer<typeof adPlatform>,
  urls: Set<string>,
  issue: Issue,
) {
  if (platform.ads.filter((item) => item.featured).length > 3)
    issue('At most three featured ads per platform.');
  if (platform.status !== 'unable_to_verify' && !platform.libraryUrl)
    issue('Verified ad-library findings require a source URL.');
  if (
    platform.libraryUrl &&
    !isLibraryUrl(platform.libraryUrl, platform.platform)
  )
    issue('The library source must belong to the matching ad platform.');
  if (
    platform.status === 'active_ads_found' &&
    !platform.ads.some((item) => item.status === 'active')
  )
    issue('Active-ad findings must include an individually linked active ad.');
  if (
    platform.status === 'no_active_ads_found' &&
    platform.ads.some((item) => item.status === 'active')
  )
    issue('Active ads conflict with a no-active-ads finding.');
  for (const item of platform.ads)
    validateAd(item, platform.platform, urls, issue);
}
function isLibraryUrl(raw: string, platform: 'google' | 'meta') {
  if (!URL.canParse(raw)) return false;
  const u = new URL(raw);
  if (platform === 'google') return u.hostname === 'adstransparency.google.com';
  return (
    ['facebook.com', 'www.facebook.com'].includes(u.hostname) &&
    /^\/ads\/library\/?$/.test(u.pathname)
  );
}
export const companyResearchResultInput = resultBase.superRefine(
  (result, ctx) => {
    const issue: Issue = (message) => ctx.addIssue({ code: 'custom', message });
    if (new Set(result.adPlatforms.map((p) => p.platform)).size !== 2)
      issue('Provide Google and Meta exactly once.');
    if (new Set(result.websitePlatforms.map((p) => p.name)).size !== 6)
      issue('Provide all six website platforms exactly once.');
    if (Date.parse(result.checkedAt) > Date.now() + 300_000)
      issue('The checked date cannot be in the future.');
    const urls = new Set<string>();
    for (const platform of result.adPlatforms)
      validateAdPlatform(platform, urls, issue);
    if (
      result.adPlatforms
        .flatMap((p) => p.ads)
        .filter((item) => item.needsImprovement).length > 3
    )
      issue('At most three improvement candidates overall.');
    for (const item of [...result.websitePlatforms, ...result.technologies])
      if (item.status !== 'unable_to_verify' && item.evidenceUrls.length === 0)
        issue(
          'Detected and not-detected technology findings require evidence.',
        );
  },
);
export const researchClaimInput = z
  .object({ claimId: z.string().uuid() })
  .strict();
export const researchCompleteInput = z
  .object({
    jobId: z.string().uuid(),
    claimId: z.string().uuid(),
    result: companyResearchResultInput,
  })
  .strict();
export const researchFailureInput = z
  .object({
    jobId: z.string().uuid(),
    claimId: z.string().uuid(),
    failureCode: z.enum([
      'source_unavailable',
      'identity_ambiguous',
      'agent_error',
    ]),
  })
  .strict();
