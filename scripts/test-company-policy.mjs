import test from 'node:test';
import assert from 'node:assert/strict';
import {
  businessDomain,
  companyProfile,
  PUBLIC_MAILBOX_DOMAINS,
} from '../artifacts/api-server/src/lib/company-policy.ts';

test('business grouping normalizes exact domains without inventing parent-company relationships', () => {
  assert.equal(businessDomain(' MAGFAST.com '), 'magfast.com');
  assert.equal(businessDomain('sales.magfast.com'), 'sales.magfast.com');
  for (const value of [
    'localhost',
    'bad_domain.com',
    'bad..com',
    '-bad.com',
    '127.0.0.1',
    'x'.repeat(254),
  ])
    assert.equal(businessDomain(value), null);
});

test('recognized shared mailbox providers and their subdomains never become companies', () => {
  for (const domain of PUBLIC_MAILBOX_DOMAINS) {
    assert.equal(businessDomain(domain), null);
    assert.equal(businessDomain(`mail.${domain}`), null);
  }
  assert.equal(businessDomain('notgmail.com'), 'notgmail.com');
});

test('company profile keeps user-provided links, normalizes whitespace and supports clearing them', () => {
  assert.deepEqual(
    companyProfile({
      name: ' Example ',
      website: ' https://example.com ',
      socialLinks: [
        {
          platform: 'linkedin',
          url: 'https://www.linkedin.com/company/example',
        },
      ],
    }),
    {
      name: 'Example',
      website: 'https://example.com/',
      socialLinks: [
        {
          platform: 'linkedin',
          url: 'https://www.linkedin.com/company/example',
        },
      ],
    },
  );
  assert.deepEqual(
    companyProfile({ name: 'Domain', website: ' ', socialLinks: [] }),
    { name: 'Domain', website: '', socialLinks: [] },
  );
});

test('unsafe websites and invalid company names fail closed', () => {
  const input = { name: 'Company', website: '', socialLinks: [] };
  for (const website of [
    'javascript:alert(1)',
    'http://example.com',
    'https://user:pass@example.com',
    'https://example.com:8443',
    'https://127.0.0.1',
    'https://localhost',
    'https://a.internal',
    `https://example.com/${'x'.repeat(501)}`,
  ])
    assert.throws(() => companyProfile({ ...input, website }));
  for (const name of [' ', 'x'.repeat(201)])
    assert.throws(() => companyProfile({ ...input, name }));
});

test('social profiles require distinct supported platforms and their own genuine HTTPS host', () => {
  const input = { name: 'Company', website: '' };
  for (const link of [
    { platform: 'linkedin', url: 'https://linkedin.com.evil.com/company/a' },
    { platform: 'linkedin', url: 'https://evil.com/linkedin' },
    { platform: 'x', url: 'https://x.com/' },
    { platform: 'other', url: 'https://example.com/profile' },
    { platform: 'linkedin', url: 'https://linkedin.com:8443/company/a' },
  ])
    assert.throws(() => companyProfile({ ...input, socialLinks: [link] }));
  const link = { platform: 'x', url: 'https://twitter.com/example' };
  assert.throws(() => companyProfile({ ...input, socialLinks: [link, link] }));
  for (const [platform, host] of [
    ['x', 'x.com'],
    ['facebook', 'facebook.com'],
    ['instagram', 'instagram.com'],
    ['youtube', 'youtube.com'],
  ])
    assert.equal(
      companyProfile({
        ...input,
        socialLinks: [{ platform, url: `https://${host}/example` }],
      }).socialLinks.length,
      1,
    );
});
