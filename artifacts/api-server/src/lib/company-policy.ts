/** Shared-mailbox domains are not evidence that contacts work for one company. */
export const PUBLIC_MAILBOX_DOMAINS = [
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'ymail.com',
  'rocketmail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'gmx.com',
  'gmx.de',
  'mail.com',
  'fastmail.com',
  'hey.com',
  'tuta.com',
  'tutanota.com',
  'zoho.com',
  'yahoo.co.uk',
  'yahoo.co.in',
  'yahoo.ca',
  'hotmail.co.uk',
  'outlook.fr',
  'qq.com',
  '163.com',
  '126.com',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'naver.com',
  'daum.net',
  'comcast.net',
  'att.net',
  'verizon.net',
  'sbcglobal.net',
  'cox.net',
  'earthlink.net',
  'btinternet.com',
] as const;

export const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function businessDomain(value: string): string | null {
  const domain = value.trim().toLowerCase();
  if (
    domain.length > 253 ||
    !DOMAIN_PATTERN.test(domain) ||
    /^\d+(?:\.\d+)+$/.test(domain) ||
    PUBLIC_MAILBOX_DOMAINS.some(
      (host) => domain === host || domain.endsWith(`.${host}`),
    )
  )
    return null;
  return domain;
}

const SOCIAL_HOSTS: Record<string, string[]> = {
  linkedin: ['linkedin.com'],
  x: ['x.com', 'twitter.com'],
  facebook: ['facebook.com'],
  instagram: ['instagram.com'],
  youtube: ['youtube.com'],
};

function publicHttps(value: string) {
  if (value.length > 500)
    throw new Error('URLs must be no longer than 500 characters.');
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !DOMAIN_PATTERN.test(url.hostname) ||
    /^\d+(?:\.\d+)+$/.test(url.hostname) ||
    /\.(?:localhost|local|internal|invalid|test)$/.test(url.hostname)
  )
    throw new Error(
      'Use a public HTTPS URL without credentials or a custom port.',
    );
  return url;
}

export function companyProfile(input: {
  name: string;
  website: string;
  socialLinks: { platform: string; url: string }[];
}) {
  const name = input.name.trim();
  if (!name || name.length > 200)
    throw new Error('Enter a company name up to 200 characters.');
  const website = input.website.trim()
    ? publicHttps(input.website.trim()).href
    : '';
  const seen = new Set<string>();
  const socialLinks = input.socialLinks.map((link) => {
    const url = publicHttps(link.url.trim());
    const hosts = SOCIAL_HOSTS[link.platform];
    if (
      !hosts ||
      seen.has(link.platform) ||
      url.pathname === '/' ||
      !hosts.some(
        (host) => url.hostname === host || url.hostname === `www.${host}`,
      )
    )
      throw new Error(
        'Use one company profile URL per platform, on that platform’s own website.',
      );
    seen.add(link.platform);
    return { platform: link.platform, url: url.href };
  });
  return { name, website, socialLinks };
}
