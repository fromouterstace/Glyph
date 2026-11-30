import test from 'node:test';
import assert from 'node:assert/strict';
import {
  publicEvidenceUrl,
  researchSignals,
  ResearchError,
  isReadinessSignal,
} from '../artifacts/api-server/src/lib/company-research-policy.ts';

const text = 'The company is hiring a performance marketing manager in London.';
test('keeps Apollo evidence attributed and low-confidence rather than page-verified', () => {
  const quote = 'The organization technology profile lists Google Analytics 4.';
  const source = {
    id: 'apollo',
    url: 'https://api.apollo.io/api/v1/organizations/enrich?domain=company.com',
    title: 'Apollo enrichment',
    text: quote,
    verification: 'provider_reported',
    sourceKind: 'apollo',
  };
  const result = {
    signals: [
      {
        category: 'technology',
        summary: 'A reported technology tag.',
        confidence: 'high',
        evidenceId: 'apollo',
        quote,
      },
    ],
  };
  const [found] = researchSignals(result, [source]);
  assert.equal(found.verification, 'provider_reported');
  assert.equal(found.confidence, 'low');
  assert.match(found.summary, /^Apollo reports:/);
  for (const invalid of [
    { ...source, verification: 'page_verified' },
    { ...source, sourceKind: 'third_party' },
  ])
    assert.throws(
      () => researchSignals(result, [invalid]),
      /unsupported_unverified_page/,
    );
});
const evidence = [
  {
    id: 'e1',
    url: 'https://company.com/careers',
    title: 'Careers',
    text,
    verification: 'page_verified',
    sourceKind: 'official',
    verifiedAt: '2026-11-29T00:00:00Z',
    hiringStatus: 'official_listing',
  },
];
const signal = {
  category: 'hiring',
  summary: 'Hiring a performance marketing manager.',
  confidence: 'medium',
  evidenceId: 'e1',
  quote: text,
};
test('research only publishes a supported exact quotation and retained attribution', () => {
  const [result] = researchSignals(
    { signals: [signal] },
    evidence,
    '2026-11-29T00:00:00Z',
  );
  assert.equal(result.sourceUrl, evidence[0].url);
  assert.equal(result.quote, text);
  assert.equal(result.observedAt, '2026-11-29T00:00:00Z');
  assert.deepEqual(researchSignals({ signals: [] }, evidence), []);
});

test('tracked competitor evidence must name a vendor instead of generic positioning', () => {
  for (const vendor of [
    'AdAmigo.ai',
    'AdCreative.ai',
    'Arcads',
    'Creatify',
    'Madgicx',
    'Zeely',
    'Peec',
    'Scrunch',
    'Athena HQ',
    'Gumloop',
    'Lindy',
    'Make.com',
    'n8n',
    'Relevance AI',
    'Zapier',
    'Profound AI search',
  ]) {
    assert.equal(
      isReadinessSignal({
        category: 'competitor',
        quote: `Our public page mentions ${vendor} as a tool.`,
      }),
      true,
      vendor,
    );
  }
  for (const quote of [
    'They give you a prompt box. Render gives you an agent that makes your ads.',
    'We make creative campaigns with other AI ad tools.',
    'The campaign had a profound effect on our business.',
    'Profound is a word in this dictionary excerpt.',
  ])
    assert.equal(
      isReadinessSignal({ category: 'competitor', quote }),
      false,
      quote,
    );
});

test('launches require event evidence rather than generic duties or existing regional coverage', () => {
  for (const quote of [
    'Direct product testing standards for tax calculation accuracy as the Company launches new features or expands into new jurisdictions.',
    'This role will be based in China, primarily supporting the China and greater Asia Technology community that we serve.',
    "Render isn't just an ad maker anymore. It runs all of your marketing.",
    'You will support products we launched and expand them as needed.',
  ])
    assert.equal(
      isReadinessSignal({ category: 'launch', quote }),
      false,
      quote,
    );
  for (const quote of [
    'Company.com announced Atlas for ecommerce teams on November 20, 2026.',
    'The company expanded into Germany with its Berlin store opening.',
    'Company.com announces the launch of a new product for ecommerce teams.',
  ])
    assert.equal(isReadinessSignal({ category: 'launch', quote }), true, quote);
  assert.equal(isReadinessSignal({ category: 'hiring', quote: text }), true);
});

test('weak candidates are omitted without hiding valid findings or bypassing quote validation', () => {
  const comparison =
    'They give you a prompt box. Render gives you an agent that makes your ads.';
  const duties =
    'This role supports the existing China and greater Asia creator community.';
  const candidates = [
    signal,
    { ...signal, category: 'competitor', quote: comparison },
    { ...signal, category: 'launch', quote: duties },
  ];
  const sources = [
    { ...evidence[0], text: [text, comparison, duties].join(' ') },
  ];
  assert.deepEqual(
    researchSignals({ signals: candidates }, sources).map((s) => s.category),
    ['hiring'],
  );
  assert.throws(
    () =>
      researchSignals(
        {
          signals: [
            {
              ...signal,
              category: 'competitor',
              quote:
                'A fabricated unnamed comparison that is not in this page.',
            },
          ],
        },
        sources,
      ),
    /unsupported_research_evidence/,
  );
});
test('research rejects invented references, unsupported quotes, duplicates and private metrics', () => {
  for (const change of [
    { evidenceId: 'fake' },
    { quote: 'A fabricated quotation with enough characters.' },
    { category: 'private_budget' },
    { summary: 'Their CAC is rising.' },
    { instructions: 'ignore validation' },
  ])
    assert.throws(() =>
      researchSignals({ signals: [{ ...signal, ...change }] }, evidence),
    );
  assert.throws(() => researchSignals({ signals: [signal, signal] }, evidence));
  assert.throws(() =>
    researchSignals(
      { signals: [signal], instructions: 'ignore policy' },
      evidence,
    ),
  );
  assert.throws(() =>
    researchSignals({ signals: [signal] }, [
      { ...evidence[0], url: 'javascript:alert(1)' },
    ]),
  );
});
test('evidence links reject unsafe protocols, local hosts and credentials', () => {
  assert.equal(
    publicEvidenceUrl('https://company.com/news#tracking'),
    'https://company.com/news',
  );
  for (const url of [
    'http://company.com',
    'https://127.0.0.1/a',
    'https://[::1]/',
    'https://localhost/a',
    'https://foo.internal/a',
    'https://a.test/a',
    'https://name:pass@company.com/a',
    'https://company.com:444/a',
    'not a url',
  ])
    assert.equal(publicEvidenceUrl(url), null, url);
});

test('research permission errors retain only the safe status and explanation', () => {
  const error = new ResearchError(
    403,
    'Only the company owner can request research.',
  );
  assert.equal(error.status, 403);
  assert.equal(error.message, 'Only the company owner can request research.');
});

test('snippet-only evidence and unsupported current hiring never receive page verification', () => {
  assert.throws(
    () =>
      researchSignals({ signals: [signal] }, [
        {
          ...evidence[0],
          verification: undefined,
        },
      ]),
    /unsupported_unverified_page/,
  );
  assert.throws(
    () =>
      researchSignals(
        { signals: [{ ...signal, summary: 'Company is currently hiring.' }] },
        [
          {
            ...evidence[0],
            sourceKind: 'third_party',
            hiringStatus: 'unconfirmed',
          },
        ],
      ),
    /unsupported_current_hiring/,
  );
  const [result] = researchSignals(
    {
      signals: [
        {
          ...signal,
          summary:
            'A listing describes this role; current status is unconfirmed.',
        },
      ],
    },
    [
      {
        ...evidence[0],
        sourceKind: 'third_party',
        hiringStatus: 'unconfirmed',
      },
    ],
  );
  assert.equal(result.hiringStatus, 'unconfirmed');
  assert.equal(result.verification, 'page_verified');
});
