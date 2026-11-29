import test from 'node:test';
import assert from 'node:assert/strict';
import {
  publicEvidenceUrl,
  researchSignals,
  ResearchError,
} from '../artifacts/api-server/src/lib/company-research-policy.ts';

const text = 'The company is hiring a performance marketing manager in London.';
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
