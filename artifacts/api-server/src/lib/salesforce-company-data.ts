import { createHash } from 'node:crypto';
import {
  businessDomain,
  PUBLIC_MAILBOX_DOMAINS,
  companyProfile,
} from './company-policy';

export type CompanySocialPlatform =
  'linkedin' | 'x' | 'facebook' | 'instagram' | 'youtube';

export function safeSalesforceWebsite(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const raw = value.trim();
  try {
    return companyProfile({
      name: 'Salesforce company',
      website: /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`,
      socialLinks: [],
    }).website;
  } catch {
    return '';
  }
}

export function safeSalesforceSocialLink(
  platform: CompanySocialPlatform,
  value: unknown,
) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  try {
    const [link] = companyProfile({
      name: 'Salesforce company',
      website: '',
      socialLinks: [
        {
          platform,
          url: /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`,
        },
      ],
    }).socialLinks;
    return link ?? null;
  } catch {
    return null;
  }
}

export function salesforceCompanyIdentity(
  company: string | null,
  email: string | null,
  website: string,
) {
  const websiteDomain = website
    ? businessDomain(new URL(website).hostname.replace(/^www\./i, ''))
    : null;
  const emailDomain = businessDomain(email?.split('@')[1] ?? '');
  const candidateDomain = emailDomain ?? websiteDomain;
  const companyName = company?.trim().replace(/\s+/g, ' ') ?? '';
  const domain =
    candidateDomain && !isPublicMailboxDomain(candidateDomain)
      ? candidateDomain
      : null;
  return {
    key: companyIdentityKey(domain, companyName),
    domain,
    name: companyName || domain || null,
  };
}

function companyIdentityKey(domain: string | null, companyName: string) {
  return (
    domain ??
    (companyName
      ? `sf-${createHash('sha256').update(companyName.toLowerCase()).digest('hex').slice(0, 32)}`
      : null)
  );
}

function isPublicMailboxDomain(domain: string) {
  return PUBLIC_MAILBOX_DOMAINS.some(
    (host) => domain === host || domain.endsWith(`.${host}`),
  );
}
