import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CompanyResearchError,
  companyResearchResultInput,
  isResearchAdUrl,
  researchUrl,
} from '../artifacts/api-server/src/lib/company-research-policy.ts';
import { researchResult } from './lib/company-research-fixture.mjs';

test('research errors retain explicit safe response status', () => {
  assert.equal(new CompanyResearchError('Invalid research').status, 400);
  assert.equal(new CompanyResearchError('Claim conflict', 409).status, 409);
});

test('research validates direct ad links, honest unknowns and sourced technology detections', () => {
  const result = researchResult();
  result.websitePlatforms[0] = {
    name: 'shopify',
    status: 'detected',
    evidenceUrls: ['https://company.example/'],
  };
  result.technologies.push({
    name: 'React',
    category: 'framework',
    status: 'not_detected',
    evidenceUrls: ['https://company.example/'],
  });
  assert.deepEqual(companyResearchResultInput.parse(result), result);
  assert.equal(
    isResearchAdUrl(
      'https://adstransparency.google.com/advertiser/AR123/creative/CR456?region=US',
      'google',
    ),
    true,
  );
  assert.equal(isResearchAdUrl('not-a-url', 'meta'), false);
});
const invalid = [
  [
    'duplicate platforms',
    (r) => {
      r.adPlatforms[1] = structuredClone(r.adPlatforms[0]);
    },
  ],
  [
    'duplicate website platforms',
    (r) => {
      r.websitePlatforms[1] = structuredClone(r.websitePlatforms[0]);
    },
  ],
  [
    'future check date',
    (r) => {
      r.checkedAt = '2099-01-01T00:00:00Z';
    },
  ],
  [
    'no source for ad status',
    (r) => {
      delete r.adPlatforms[0].libraryUrl;
    },
  ],
  [
    'wrong platform source',
    (r) => {
      r.adPlatforms[0].libraryUrl = 'https://evil.example/';
    },
  ],
  [
    'active status without active creative',
    (r) => {
      r.adPlatforms[0].ads = [];
    },
  ],
  [
    'contradictory inactive status',
    (r) => {
      r.adPlatforms[0].status = 'no_active_ads_found';
    },
  ],
  [
    'search link instead of direct ad',
    (r) => {
      r.adPlatforms[0].ads[0].url =
        'https://www.facebook.com/ads/library/?q=company';
    },
  ],
  [
    'wrong ad platform',
    (r) => {
      r.adPlatforms[0].ads[0].url =
        'https://adstransparency.google.com/advertiser/AR1/creative/CR1';
    },
  ],
  [
    'malformed ad URL',
    (r) => {
      r.adPlatforms[0].ads[0].url = 'bad';
    },
  ],
  [
    'duplicate ad with tracking query',
    (r) => {
      r.adPlatforms[0].ads.push({
        ...r.adPlatforms[0].ads[0],
        url: 'https://facebook.com/ads/library/?id=12345&tracking=other',
      });
    },
  ],
  [
    'missing requested grouping',
    (r) => {
      r.adPlatforms[0].ads[0].featured = false;
    },
  ],
  [
    'invalid chronology',
    (r) => {
      Object.assign(r.adPlatforms[0].ads[0], {
        firstShownAt: '2026-12-02T00:00:00Z',
        lastShownAt: '2026-12-01T00:00:00Z',
      });
    },
  ],
  [
    'too many featured ads',
    (r) => {
      r.adPlatforms[0].ads = Array.from({ length: 4 }, (_, i) => ({
        ...r.adPlatforms[0].ads[0],
        url: `https://facebook.com/ads/library/?id=${i}`,
      }));
    },
  ],
  [
    'too many review candidates',
    (r) => {
      r.adPlatforms[0].ads = Array.from({ length: 4 }, (_, i) => ({
        ...r.adPlatforms[0].ads[0],
        url: `https://facebook.com/ads/library/?id=${i}`,
        featured: false,
        needsImprovement: true,
      }));
    },
  ],
  [
    'unsupported recommendation fields',
    (r) => {
      r.adPlatforms[0].ads[0].recommendedImprovements = 'Write a new headline';
    },
  ],
  [
    'detection without evidence',
    (r) => {
      r.websitePlatforms[0].status = 'detected';
    },
  ],
  [
    'negative technology without inspected source',
    (r) => {
      r.technologies.push({
        name: 'Wix',
        category: 'platform',
        status: 'not_detected',
        evidenceUrls: [],
      });
    },
  ],
];
for (const [name, mutate] of invalid)
  test(`research rejects ${name}`, () => {
    const result = researchResult();
    mutate(result);
    assert.equal(companyResearchResultInput.safeParse(result).success, false);
  });
test('research rejects unsafe evidence URLs without fetching them', () => {
  for (const url of [
    'http://company.example',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://localhost/',
    'https://host.internal/',
    'https://user:password@company.example/',
    'https://company.example:444/',
    'javascript:alert(1)',
    'bad',
  ])
    assert.equal(researchUrl.safeParse(url).success, false, url);
});
