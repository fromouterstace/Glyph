import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
  mailbox,
} from './helpers/service-harness.mjs';
vi.mock('../../artifacts/api-server/src/lib/csv-repair-explanation', () => ({
  explainCsvRepairs: vi.fn(async () => ({
    explanationStatus: 'unavailable',
    explanation: 'Claude is unavailable. Review deterministic findings.',
  })),
}));
const org = '00Diw000004VvfeAAA';
const id = (number) => `00Q${String(number).padStart(12, '0')}AAA`;
const lead = (number = 1, extra = {}) => ({
  Id: id(number),
  FirstName: 'Test',
  LastName: 'Person',
  Email: 'person@example.invalid',
  Company: 'Fixture',
  IsConverted: false,
  HasOptedOutOfEmail: false,
  ...extra,
});
let h, rows, reads, mode, user;
const originalAdmins = process.env.GLYPH_ADMIN_EMAILS;
beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = mailbox;
  h = await serviceHarness();
});
beforeEach(() => {
  rows = [lead()];
  reads = [];
  mode = 'ok';
  user = `csv_admin_${Math.random()}`;
  edge.getUser.mockResolvedValue({
    emailAddresses: [
      { emailAddress: mailbox, verification: { status: 'verified' } },
    ],
  });
  edge.proxy.mockImplementation((integration, path, options) => {
    if (integration !== 'salesforce')
      return defaultProvider(integration, path, options);
    expect(options.method).toBe('GET');
    reads.push(path);
    if (mode === 'quota')
      return json([{ errorCode: 'REQUEST_LIMIT_EXCEEDED' }], 403);
    if (path === '/services/oauth2/userinfo')
      return json({
        organization_id:
          mode === 'changed' && reads.length > 1 ? '00D000000000002AAA' : org,
        user_id: '005000000000001AAA',
      });
    if (path.includes('/query?'))
      return json({ records: rows, done: mode !== 'partial' });
    throw new Error('Unexpected Salesforce path');
  });
});
afterAll(async () => {
  await h.close();
  if (originalAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = originalAdmins;
});
const input = () => ({
  organizationId: org,
  rows: [{ row: 2, leadId: '', email: 'person@example.invalid' }],
});
const request = (body = input(), extra = {}) =>
  h.request('/salesforce/csv-repair', { user, method: 'POST', body, ...extra });
test('returns review-only suggestions from exact eligible email matches', async () => {
  const response = await request();
  expect(response.status).toBe(200);
  expect((await response.json()).findings[0]).toMatchObject({
    row: 2,
    status: 'proposed',
    proposedLeadId: id(1),
  });
  expect(reads).toHaveLength(3);
  expect(decodeURIComponent(reads[1])).toContain(
    "Email IN ('person@example.invalid')",
  );
  expect(decodeURIComponent(reads[1])).not.toContain('IsConverted = false');
});
test.each([
  ['ambiguous', [lead(1), lead(2)]],
  ['ineligible', [lead(1, { HasOptedOutOfEmail: true })]],
  ['ineligible', [lead(1, { IsConverted: true })]],
  ['unresolved', []],
  ['unresolved', [lead(1, { Email: 'other@example.invalid' })]],
])('fails closed for %s results', async (status, records) => {
  rows = records;
  const response = await request();
  expect(response.status).toBe(200);
  expect((await response.json()).findings[0]).toMatchObject({
    status,
    proposedLeadId: null,
  });
});
test('rejects anonymous, cross-origin and non-administrator requests without provider reads', async () => {
  expect((await request(input(), { user: null })).status).toBe(401);
  expect(
    (await request(input(), { headers: { origin: 'https://evil.invalid' } }))
      .status,
  ).toBe(403);
  edge.getUser.mockResolvedValue({
    emailAddresses: [
      {
        emailAddress: 'ordinary@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  });
  expect((await request()).status).toBe(403);
  expect(reads).toEqual([]);
});
test.each(['changed', 'partial'])(
  'returns no repairs when the provider is %s',
  async (failure) => {
    mode = failure;
    expect((await request()).status).toBe(409);
  },
);
test('rechecks administrator permission after provider work before returning findings', async () => {
  edge.proxy.mockImplementation((integration, path, options) => {
    if (integration !== 'salesforce')
      return defaultProvider(integration, path, options);
    expect(options.method).toBe('GET');
    if (path === '/services/oauth2/userinfo')
      return json({ organization_id: org, user_id: '005000000000001AAA' });
    edge.getUser.mockResolvedValue({
      emailAddresses: [
        {
          emailAddress: 'ordinary@example.invalid',
          verification: { status: 'verified' },
        },
      ],
    });
    return json({ records: rows, done: true });
  });
  const response = await request();
  expect(response.status).toBe(403);
  expect(await response.json()).not.toHaveProperty('findings');
});
test('pins organization before querying and bounds request rows', async () => {
  expect(
    (await request({ ...input(), organizationId: '00D000000000002AAA' }))
      .status,
  ).toBe(409);
  expect(reads).toHaveLength(1);
  reads = [];
  expect(
    (
      await request({
        ...input(),
        rows: Array.from({ length: 201 }, (_, index) => ({
          ...input().rows[0],
          row: index + 2,
        })),
      })
    ).status,
  ).toBe(400);
  expect(reads).toEqual([]);
});
test('does not infer an ID without an exact email or overwrite a conflicting existing ID', async () => {
  const response = await request({
    ...input(),
    rows: [
      { row: 2, leadId: '', email: '' },
      { row: 3, leadId: id(1), email: 'other@example.invalid' },
    ],
  });
  expect(
    (await response.json()).findings.map((finding) => finding.status),
  ).toEqual(['unresolved', 'conflict']);
});
test('bounds repeated expensive repair attempts', async () => {
  for (let index = 0; index < 4; index++)
    expect((await request()).status).toBe(200);
  const response = await request();
  expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('60');
});
test('honors Salesforce quota failures without falling back to guesses', async () => {
  mode = 'quota';
  const response = await request();
  expect(response.status).toBe(429);
  expect(await response.json()).not.toHaveProperty('findings');
});
