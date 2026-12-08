import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, expect, test, vi } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
  gmailConnections,
} from './helpers/service-harness.mjs';

const mocked = vi.hoisted(() => ({
  prepare: vi.fn(async (ownerId) => ({
    ownerId,
    mailboxEmail: 'stacy@frevana.com',
    publicOrigin: 'https://glyph.example',
  })),
  mailbox: vi.fn(async () => 'stacy@frevana.com'),
  send: vi.fn(
    async () =>
      new Response(JSON.stringify({ id: 'notification-confirmed' }), {
        status: 200,
      }),
  ),
  find: vi.fn(async () => null),
  slack: vi.fn(async () => '12345.0001'),
}));
vi.mock('../../artifacts/api-server/src/lib/gmail', async (original) => ({
  ...(await original()),
  userMailboxEmail: mocked.mailbox,
  userGmailRequest: mocked.send,
  findSentMessage: mocked.find,
}));
vi.mock(
  '../../artifacts/api-server/src/lib/slack-provider',
  async (original) => ({
    ...(await original()),
    resolveSlackDestination: vi.fn(async () => ({
      teamId: 'fixture-team',
      channelId: 'fixture-channel',
      channelName: 'ops-sales',
    })),
    verifySlackDestination: vi.fn(async () => {}),
    postSlackActivity: mocked.slack,
  }),
);
vi.mock(
  '../../artifacts/api-server/src/lib/sequence-enrollment',
  async (original) => ({
    ...(await original()),
    prepareSequenceEnrollment: mocked.prepare,
  }),
);
// The mock path is relative to this fixture; provider writes are still rejected
// below, so verification can never deliver an email.
const reviewer = 'stacy@frevana.com';
const originalAdmins = process.env.GLYPH_ADMIN_EMAILS;
const org = '00D000000000001AAA';
const leadId = (n) => `00Q${String(n).padStart(12, '0')}`;
let h, api, metadata, leadRows, completedBatch, pendingDraft;
function provider(integration, path, options) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, options);
  if (options.method !== 'GET') throw new Error('Unexpected Salesforce write');
  if (path === '/services/oauth2/userinfo')
    return json({ organization_id: org, user_id: '005000000000001AAA' });
  if (path.endsWith('/Lead/describe'))
    return json({
      name: 'Lead',
      label: 'Lead',
      queryable: true,
      fields: ['City', 'State', 'Country'].map((name) => ({
        name,
        label: name,
        type: 'string',
      })),
    });
  if (path.includes('/query?')) {
    const query = new URL(path, 'https://fixture.invalid').searchParams.get(
      'q',
    );
    return json({
      done: true,
      records: leadRows.filter(
        (row) =>
          query.includes(`'${row.Id.slice(0, 15)}'`) ||
          query.includes(`'${row.Id}'`),
      ),
    });
  }
  throw new Error(`Unexpected Salesforce request ${path}`);
}
async function stageBatch(count = 1, finish = true) {
  const batch = await api.startIndividualBatch('reviewer', {
    externalId: randomUUID(),
    organizationId: org,
    leadIds: Array.from({ length: count }, (_, index) => leadId(index + 1)),
  });
  const copies = batch.leadIds.map((id) => ({
    leadId: id,
    researchSummary: 'Attributed buying signal',
    researchSources: ['https://example.invalid/research'],
    steps: [
      {
        subject: 'Personal introduction',
        body: 'Copy approved only by human',
        delayDays: 0,
      },
      { subject: 'Follow up', body: 'Second personalized step', delayDays: 2 },
    ],
  }));
  await api.stageIndividualDrafts('reviewer', {
    batchId: batch.id,
    drafts: copies,
  });
  if (finish) await api.completeIndividualBatch('reviewer', batch.id);
  return { batch, copies };
}
async function stageLeadForReview(id, stepCount = 3) {
  const batch = await api.startIndividualBatch('reviewer', {
    externalId: randomUUID(),
    organizationId: org,
    leadIds: [id],
  });
  await api.stageIndividualDrafts('reviewer', {
    batchId: batch.id,
    drafts: [
      {
        leadId: id,
        steps: Array.from({ length: stepCount }, (_, index) => ({
          subject: `Step ${index + 1}`,
          body: `Copy ${index + 1}`,
          delayDays: index === 0 ? 0 : 2,
        })),
      },
    ],
  });
  await api.completeIndividualBatch('reviewer', batch.id);
  const [row] = (
    await h.sql('SELECT id FROM glyph_individual_drafts WHERE lead_id=$1', [id])
  ).rows;
  return row.id;
}
const requestedSchedule = [
  { sendDate: '2027-01-10', sendTime: '07:31' },
  { sendDate: '2027-01-14', sendTime: '07:31' },
  { sendDate: '2027-01-16', sendTime: '07:31' },
];
const request = (path, options = {}) =>
  h.request(`/individual-sequences${path}`, { user: 'reviewer', ...options });
const counts = async () =>
  (
    await h.sql(
      'SELECT (SELECT count(*)::int FROM glyph_sequence_enrollments) AS enrollments, (SELECT count(*)::int FROM glyph_individual_notifications) AS notifications',
    )
  ).rows[0];
beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = reviewer;
  h = await serviceHarness();
  api =
    await import('../../artifacts/api-server/src/lib/individual-sequence-intake.ts');
  metadata =
    await import('../../artifacts/api-server/src/lib/salesforce-field-metadata.ts');
});
beforeEach(async () => {
  metadata.invalidateSalesforceDescription('Lead', {
    organizationId: org,
    userId: '005000000000001AAA',
  });
  await h.sql(
    'TRUNCATE glyph_individual_notifications, glyph_individual_drafts, glyph_individual_batches, glyph_sequence_attempts, glyph_sequence_enrollments, glyph_sequences, glyph_contacts CASCADE',
  );
  edge.now = Date.UTC(2027, 0, 2, 8);
  edge.getUser.mockImplementation(async (id) => ({
    emailAddresses: [
      {
        emailAddress: id === 'reviewer' ? reviewer : 'other@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  edge.connections.mockResolvedValue(gmailConnections());
  edge.proxy.mockReset().mockImplementation(provider);
  mocked.prepare.mockReset().mockImplementation(async (ownerId) => ({
    ownerId,
    mailboxEmail: reviewer,
    publicOrigin: 'https://glyph.example',
  }));
  mocked.send.mockClear();
  mocked.find.mockReset().mockResolvedValue(null);
  mocked.slack.mockReset().mockResolvedValue('12345.0001');
  leadRows = [1, 2].map((n) => ({
    Id: `${leadId(n)}AAA`,
    FirstName: 'Lead',
    LastName: `Person ${n}`,
    Email: `lead${n}@example.invalid`,
    Company: 'Company',
    IsConverted: false,
    HasOptedOutOfEmail: false,
    City: 'New York',
    State: 'NY',
    Country: 'United States',
  }));
  ({ batch: completedBatch } = await stageBatch());
  pendingDraft = (await (await request('')).json()).drafts[0];
});
afterAll(async () => {
  if (originalAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = originalAdmins;
  await h?.close();
});

test('activity outbound queue merges owner drafts, sequence steps and reviewer drafts without copy', async () => {
  const messageId = randomUUID();
  const sequenceId = randomUUID();
  const enrollmentId = randomUUID();
  const contactId = randomUUID();
  const pausedSequenceId = randomUUID();
  const pausedEnrollmentId = randomUUID();
  const pausedContactId = randomUUID();
  const attentionEnrollmentId = randomUUID();
  const attentionMessageId = randomUUID();
  const attentionAttemptId = randomUUID();
  const attentionContactId = randomUUID();
  const steps = [
    { subject: 'Queued subject', body: 'PRIVATE_QUEUE_COPY', delayHours: 0 },
  ];
  await h.sql(
    `INSERT INTO glyph_messages
      (id, owner_id, recipient_email, recipient_name, subject, body, pixel_token, rfc_message_id)
     VALUES ($1, 'reviewer', 'manual@example.invalid', 'Manual Recipient',
       'Saved email draft', 'PRIVATE_QUEUE_COPY', $2, $3)`,
    [messageId, randomUUID(), `${messageId}@glyph.mail`],
  );
  await h.sql(
    `INSERT INTO glyph_contacts (id, owner_id, first_name, last_name, email, email_suffix)
     VALUES ($1, 'reviewer', 'Sequence', 'Recipient', 'sequence@example.invalid', 'example.invalid')`,
    [contactId],
  );
  await h.sql(
    `INSERT INTO glyph_sequences (id, owner_id, name, steps, status)
     VALUES ($1, 'reviewer', 'Queue sequence', $2::jsonb, 'active')`,
    [sequenceId, JSON.stringify(steps)],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments
      (id, owner_id, sequence_id, contact_email, contact_name, mailbox_email, origin, steps, status, next_at)
     VALUES ($1, 'reviewer', $2, 'sequence@example.invalid', 'Sequence Recipient',
       'stacy@frevana.com', 'https://glyph.example', $3::jsonb, 'active', '2027-01-03T15:00:00Z')`,
    [enrollmentId, sequenceId, JSON.stringify(steps)],
  );
  await h.sql(
    `INSERT INTO glyph_contacts (id, owner_id, first_name, last_name, email, email_suffix)
     VALUES ($1, 'reviewer', 'Paused', 'Recipient', 'paused@example.invalid', 'example.invalid')`,
    [pausedContactId],
  );
  await h.sql(
    `INSERT INTO glyph_sequences (id, owner_id, name, steps, status)
     VALUES ($1, 'reviewer', 'Paused queue sequence', $2::jsonb, 'paused')`,
    [pausedSequenceId, JSON.stringify(steps)],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments
      (id, owner_id, sequence_id, contact_email, contact_name, mailbox_email, origin, steps, status, next_at)
     VALUES ($1, 'reviewer', $2, 'paused@example.invalid', 'Paused Recipient',
       'stacy@frevana.com', 'https://glyph.example', $3::jsonb, 'active', '2027-01-03T16:00:00Z')`,
    [pausedEnrollmentId, pausedSequenceId, JSON.stringify(steps)],
  );
  await h.sql(
    `INSERT INTO glyph_contacts (id, owner_id, first_name, last_name, email, email_suffix)
     VALUES ($1, 'reviewer', 'Attention', 'Recipient', 'attention@example.invalid', 'example.invalid')`,
    [attentionContactId],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments
      (id, owner_id, sequence_id, contact_email, contact_name, mailbox_email, origin, steps, status, next_at)
     VALUES ($1, 'reviewer', $2, 'attention@example.invalid', 'Attention Recipient',
       'stacy@frevana.com', 'https://glyph.example', $3::jsonb, 'needs_attention', '2027-01-03T17:00:00Z')`,
    [attentionEnrollmentId, sequenceId, JSON.stringify(steps)],
  );
  await h.sql(
    `INSERT INTO glyph_messages
      (id, owner_id, recipient_email, recipient_name, subject, body, pixel_token, rfc_message_id, status)
     VALUES ($1, 'reviewer', 'attention@example.invalid', 'Attention Recipient',
       'Sequence attempt', 'PRIVATE_SEQUENCE_COPY', $2, $3, 'failed')`,
    [attentionMessageId, randomUUID(), `${attentionMessageId}@glyph.mail`],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_attempts (id, owner_id, enrollment_id, step, message_id)
     VALUES ($1, 'reviewer', $2, 0, $3)`,
    [attentionAttemptId, attentionEnrollmentId, attentionMessageId],
  );

  const response = await h.request('/activity/outbound-queue', {
    user: 'reviewer',
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const queue = await response.json();
  expect(queue).toMatchObject({
    reviewAccess: 'available',
    summary: {
      total: 5,
      emailDrafts: 1,
      emailFailed: 0,
      sequenceActive: 1,
      sequencePaused: 1,
      sequenceNeedsAttention: 1,
      individualPendingReview: 1,
    },
  });
  expect(queue.items.map(({ source }) => source).sort()).toEqual([
    'email',
    'individual_review',
    'sequence',
    'sequence',
    'sequence',
  ]);
  expect(queue.items.find(({ id }) => id === pausedEnrollmentId)?.status).toBe(
    'paused',
  );
  expect(
    queue.items.find(({ id }) => id === attentionEnrollmentId)?.status,
  ).toBe('needs_attention');
  expect(JSON.stringify(queue)).not.toContain('PRIVATE_QUEUE_COPY');
  expect(JSON.stringify(queue)).not.toContain('PRIVATE_SEQUENCE_COPY');
  expect(JSON.stringify(queue)).not.toContain('lastError');

  const otherMessageId = randomUUID();
  await h.sql(
    `INSERT INTO glyph_messages
      (id, owner_id, recipient_email, recipient_name, subject, body, pixel_token, rfc_message_id)
     VALUES ($1, 'other', 'other@example.invalid', 'Other Recipient',
       'Other owner draft', 'OTHER_PRIVATE_COPY', $2, $3)`,
    [otherMessageId, randomUUID(), `${otherMessageId}@glyph.mail`],
  );
  const other = await h.request('/activity/outbound-queue', { user: 'other' });
  expect(other.status).toBe(200);
  expect(await other.json()).toMatchObject({
    reviewAccess: 'restricted',
    summary: { total: 1, emailDrafts: 1, individualPendingReview: 0 },
    items: [{ id: otherMessageId, source: 'email' }],
  });
});

test('approval reuses metadata while keeping both identity checks and fresh Lead eligibility reads', async () => {
  const secondId = await stageLeadForReview(leadId(2));
  edge.proxy.mockClear();
  const approve = (id, revision = 1) =>
    request(`/${id}/approve`, {
      method: 'POST',
      body: { revision, permissionConfirmed: true },
    });
  expect((await approve(pendingDraft.id, pendingDraft.revision)).status).toBe(
    200,
  );
  expect((await approve(secondId)).status).toBe(200);
  const sfPaths = edge.proxy.mock.calls
    .filter(([name]) => name === 'salesforce')
    .map(([, path]) => path);
  expect(
    sfPaths.filter((path) => path.endsWith('/Lead/describe')),
  ).toHaveLength(1);
  expect(
    sfPaths.filter((path) => path === '/services/oauth2/userinfo'),
  ).toHaveLength(4);
  expect(sfPaths.filter((path) => path.includes('/query?'))).toHaveLength(2);
  expect(mocked.prepare).toHaveBeenCalledTimes(2);
  expect((await counts()).enrollments).toBe(2);
});

test('warm metadata never bypasses a new opt-out or connection identity change', async () => {
  const secondId = await stageLeadForReview(leadId(2));
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: pendingDraft.revision, permissionConfirmed: true },
      })
    ).status,
  ).toBe(200);
  leadRows[1].HasOptedOutOfEmail = true;
  edge.proxy.mockClear();
  const blocked = await request(`/${secondId}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(blocked.status).not.toBe(200);
  expect((await counts()).enrollments).toBe(1);
  expect(
    edge.proxy.mock.calls.some(([, path]) => path.endsWith('/Lead/describe')),
  ).toBe(false);
  leadRows[1].HasOptedOutOfEmail = false;
  let identities = 0;
  edge.proxy.mockImplementation((integration, path, options) => {
    if (integration === 'salesforce' && path === '/services/oauth2/userinfo') {
      identities++;
      return json({
        organization_id: org,
        user_id: identities === 1 ? '005000000000001AAA' : '005000000000002AAA',
      });
    }
    return provider(integration, path, options);
  });
  const changed = await request(`/${secondId}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(changed.status).not.toBe(200);
  expect((await counts()).enrollments).toBe(1);
  expect(mocked.send).not.toHaveBeenCalled();
});

test('metadata cache coalesces cold reads, clones results and expires after thirty seconds', async () => {
  let now = 0;
  const read = vi.fn(async (name) => ({
    name,
    label: name,
    queryable: true,
    fields: [],
  }));
  const cache = metadata.createSalesforceDescriptionCache(read, () => now);
  const identity = { organizationId: org, userId: '005000000000001AAA' };
  const [one, two] = await Promise.all([
    cache.describe('Lead', identity),
    cache.describe('Lead', identity),
  ]);
  expect(read).toHaveBeenCalledTimes(1);
  one.fields.push({ name: 'Changed' });
  expect(two.fields).toEqual([]);
  now = 29_999;
  expect((await cache.describe('Lead', identity)).fields).toEqual([]);
  expect(read).toHaveBeenCalledTimes(1);
  now = 30_000;
  await cache.describe('Lead', identity);
  expect(read).toHaveBeenCalledTimes(2);
});

test('metadata cache separates organization, Salesforce user and object, and bounds retained keys', async () => {
  const read = vi.fn(async (name) => ({
    name,
    label: name,
    queryable: true,
    fields: [],
  }));
  const cache = metadata.createSalesforceDescriptionCache(read);
  const identity = { organizationId: org, userId: '005000000000001AAA' };
  for (const [object, who] of [
    ['Lead', identity],
    ['Lead', { ...identity, organizationId: '00D000000000002AAA' }],
    ['Lead', { ...identity, userId: '005000000000002AAA' }],
    ['Account', identity],
  ])
    await cache.describe(object, who);
  expect(read).toHaveBeenCalledTimes(4);
  for (let n = 3; n < 40; n++)
    await cache.describe('Lead', { ...identity, userId: String(n) });
  const before = read.mock.calls.length;
  await cache.describe('Lead', identity);
  expect(read).toHaveBeenCalledTimes(before + 1);
});

test('failed or unpinned metadata reads are not retained and invalid names fail before a read', async () => {
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error('provider unavailable'))
    .mockResolvedValue({
      name: 'Lead',
      label: 'Lead',
      queryable: true,
      fields: [],
    });
  const cache = metadata.createSalesforceDescriptionCache(read);
  const identity = { organizationId: org, userId: '005000000000001AAA' };
  await expect(cache.describe('Lead', identity)).rejects.toThrow(
    'provider unavailable',
  );
  await cache.describe('Lead', identity);
  expect(read).toHaveBeenCalledTimes(2);
  await cache.describe('Lead');
  await cache.describe('Lead');
  expect(read).toHaveBeenCalledTimes(4);
  await expect(cache.describe('../Lead', identity)).rejects.toThrow();
  expect(read).toHaveBeenCalledTimes(4);
});

test('invalidating pending metadata cannot let an old completion replace the new cache entry', async () => {
  let finish;
  const read = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({
      name: 'Lead',
      label: 'New metadata',
      queryable: true,
      fields: [],
    });
  const cache = metadata.createSalesforceDescriptionCache(read);
  const identity = { organizationId: org, userId: '005000000000001AAA' };
  const old = cache.describe('Lead', identity);
  await Promise.resolve();
  cache.invalidate('Lead', identity);
  await cache.describe('Lead', identity);
  finish({ name: 'Lead', label: 'Old metadata', queryable: true, fields: [] });
  await old;
  expect((await cache.describe('Lead', identity)).label).toBe('New metadata');
  expect(read).toHaveBeenCalledTimes(2);
});

function importInput() {
  return {
    externalId: randomUUID(),
    batchName: 'Spring acquisition',
    organizationId: org,
    leadIds: [leadId(2)],
    complete: true,
    drafts: [
      {
        leadId: leadId(2),
        researchSummary: 'Public company research',
        researchSources: ['https://example.invalid/evidence'],
        steps: [0, 2, 2].map((delayDays, index) => ({
          subject: 'Personalized outreach',
          body: `Distinct researched body ${index + 1}`,
          delayDays,
        })),
      },
    ],
  };
}
test('browser import persists separate pending copy and exact replay does not duplicate or enroll', async () => {
  const body = importInput();
  const first = await request('/import', { method: 'POST', body });
  expect(first.status).toBe(200);
  expect(await first.json()).toMatchObject({
    accepted: 1,
    stagedCount: 1,
    complete: true,
  });
  const repeated = await request('/import', { method: 'POST', body });
  expect(repeated.status).toBe(200);
  expect(await repeated.json()).toMatchObject({
    accepted: 0,
    alreadyStaged: 1,
  });
  const queue = await (await request('')).json();
  const draft = queue.drafts.find((row) => row.leadId === leadId(2));
  expect(draft).toMatchObject({
    batchName: 'Spring acquisition',
    status: 'pending_review',
    sequenceId: null,
    enrollmentId: null,
  });
  expect(draft.steps.map((step) => step.body)).toEqual(
    body.drafts[0].steps.map((step) => step.body),
  );
  const detail = await (await request(`/${draft.id}`)).json();
  expect(detail.draft.batchName).toBe('Spring acquisition');
  expect(await counts()).toEqual({ enrollments: 0, notifications: 4 });
  expect(mocked.send).not.toHaveBeenCalled();
});
test('browser import denies anonymous, nonreviewer and cross-origin callers before provider reads', async () => {
  const body = importInput();
  edge.proxy.mockClear();
  for (const options of [
    { user: null },
    { user: 'other' },
    { headers: { origin: 'https://other.example' } },
  ]) {
    const response = await request('/import', {
      method: 'POST',
      body,
      ...options,
    });
    expect([401, 403]).toContain(response.status);
  }
  expect(edge.proxy).not.toHaveBeenCalled();
  expect(await counts()).toEqual({ enrollments: 0, notifications: 2 });
});
test('browser import rejects invalid copy before writes and changed replay preserves saved copy', async () => {
  const body = importInput();
  const invalid = structuredClone(body);
  invalid.drafts[0].researchSources = ['http://example.invalid'];
  expect(
    (await request('/import', { method: 'POST', body: invalid })).status,
  ).toBe(400);
  expect(
    (await h.sql('SELECT count(*)::int AS count FROM glyph_individual_batches'))
      .rows[0].count,
  ).toBe(1);
  expect((await request('/import', { method: 'POST', body })).status).toBe(200);
  const changed = structuredClone(body);
  changed.drafts[0].steps[0].body = 'Replacement copy';
  expect(
    (await request('/import', { method: 'POST', body: changed })).status,
  ).toBe(409);
  const renamed = { ...body, batchName: 'Changed cohort name' };
  expect(
    (await request('/import', { method: 'POST', body: renamed })).status,
  ).toBe(409);
  const stored = (
    await h.sql('SELECT steps FROM glyph_individual_drafts WHERE lead_id=$1', [
      leadId(2),
    ])
  ).rows[0];
  expect(stored.steps[0].body).toBe(body.drafts[0].steps[0].body);
});
test('an interrupted browser import can resume chunks but cannot complete a missing manifest', async () => {
  const body = importInput();
  body.leadIds.push(leadId(1));
  expect((await request('/import', { method: 'POST', body })).status).toBe(409);
  const next = structuredClone(body);
  next.drafts[0].leadId = leadId(1);
  const resumed = await request('/import', { method: 'POST', body: next });
  expect(resumed.status).toBe(200);
  expect(await resumed.json()).toMatchObject({
    stagedCount: 2,
    expectedCount: 2,
    complete: true,
  });
  expect((await request('/import', { method: 'POST', body })).status).toBe(200);
  expect(await counts()).toEqual({ enrollments: 0, notifications: 4 });
});
test('MCP intake creates no enrollment and queues exactly two notifications only after complete', async () => {
  expect(await counts()).toEqual({ enrollments: 0, notifications: 2 });
  const batch = await api.startIndividualBatch('reviewer', {
    externalId: randomUUID(),
    organizationId: org,
    leadIds: [leadId(1), leadId(2)],
  });
  await expect(
    api.completeIndividualBatch('reviewer', batch.id),
  ).rejects.toThrow(/0\/2/);
  expect(await counts()).toEqual({ enrollments: 0, notifications: 2 });
  await api.completeIndividualBatch('reviewer', completedBatch.id);
  expect((await counts()).notifications).toBe(2);
});
test('archive retains all copy, excludes unapproved drafts and preserves an approved sibling enrollment', async () => {
  const { batch } = await stageBatch(2);
  const [toApprove] = (
    await h.sql(
      'SELECT id FROM glyph_individual_drafts WHERE batch_id=$1 ORDER BY lead_id',
      [batch.id],
    )
  ).rows;
  const approved = await request(`/${toApprove.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(approved.status).toBe(200);
  const before = (await h.sql('SELECT * FROM glyph_sequence_enrollments')).rows;
  const result = await request('/archive-unapproved', {
    method: 'POST',
    body: { confirm: true },
  });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ archivedCount: 2 });
  const queue = await (await request('')).json();
  expect(queue.drafts).toEqual([]);
  expect(queue.notifications).toEqual([]);
  const retained = (
    await h.sql(
      'SELECT status, archived_at, steps FROM glyph_individual_drafts',
    )
  ).rows;
  expect(retained).toHaveLength(3);
  expect(retained.filter((row) => row.archived_at)).toHaveLength(2);
  expect(retained.every((row) => row.steps[0].body)).toBe(true);
  expect(
    retained.find((row) => row.status === 'approved').archived_at,
  ).toBeNull();
  expect(
    (await h.sql('SELECT * FROM glyph_sequence_enrollments')).rows,
  ).toEqual(before);
  const approvedQueue = await (await request('?status=approved')).json();
  expect(approvedQueue.drafts).toHaveLength(1);
  expect((await request(`/${toApprove.id}`)).status).toBe(200);
  const repeated = await request('/archive-unapproved', {
    method: 'POST',
    body: { confirm: true },
  });
  expect(await repeated.json()).toEqual({ archivedCount: 0 });
});
test('archived drafts reject stale edits, approvals, intake retries, completion and unclaimed review alerts', async () => {
  const staleAlerts = (
    await h.sql('SELECT * FROM glyph_individual_notifications')
  ).rows;
  await request('/archive-unapproved', {
    method: 'POST',
    body: { confirm: true },
  });
  expect((await request(`/${pendingDraft.id}`)).status).toBe(404);
  expect(
    (
      await request(`/${pendingDraft.id}`, {
        method: 'PATCH',
        body: { revision: 1, steps: pendingDraft.steps },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(404);
  await expect(
    api.startIndividualBatch('reviewer', {
      externalId: completedBatch.externalId,
      organizationId: org,
      leadIds: [leadId(1)],
    }),
  ).rejects.toThrow(/archived/);
  await expect(
    api.stageIndividualDrafts('reviewer', {
      batchId: completedBatch.id,
      drafts: [
        {
          leadId: leadId(1),
          steps: [{ subject: 'Retry', body: 'Retry', delayDays: 0 }],
        },
      ],
    }),
  ).rejects.toThrow(/archived/);
  await expect(
    api.completeIndividualBatch('reviewer', completedBatch.id),
  ).rejects.toThrow(/archived/);
  const { deliverIndividualReviewNotification } =
    await import('../../artifacts/api-server/src/lib/individual-sequence-notifications.ts');
  for (const row of staleAlerts) {
    await deliverIndividualReviewNotification({
      ...row,
      ownerId: row.owner_id,
      batchId: row.batch_id,
    });
  }
  expect(mocked.send).not.toHaveBeenCalled();
  expect(mocked.slack).not.toHaveBeenCalled();
  expect((await counts()).enrollments).toBe(0);
});
test('archiving requires reviewer, browser origin and explicit confirmation', async () => {
  for (const [options, status] of [
    [{ user: null }, 401],
    [{ user: 'other' }, 403],
    [{ headers: { origin: 'https://evil.invalid' } }, 403],
    [{ body: { confirm: false } }, 400],
  ]) {
    const response = await request('/archive-unapproved', {
      method: 'POST',
      body: { confirm: true },
      ...options,
    });
    expect(response.status).toBe(status);
  }
  expect((await (await request('')).json()).drafts).toHaveLength(1);
});
test('archiving never updates another account drafts', async () => {
  const otherBatch = randomUUID();
  await h.sql(
    'INSERT INTO glyph_individual_batches (id,owner_id,external_id,organization_id,lead_ids) VALUES ($1,$2,$3,$4,$5)',
    [otherBatch, 'other', randomUUID(), org, JSON.stringify([leadId(1)])],
  );
  await h.sql(
    'UPDATE glyph_individual_drafts SET owner_id=$2,batch_id=$3 WHERE id=$1',
    [pendingDraft.id, 'other', otherBatch],
  );
  const result = await request('/archive-unapproved', {
    method: 'POST',
    body: { confirm: true },
  });
  expect(await result.json()).toEqual({ archivedCount: 0 });
  expect(
    (await h.sql('SELECT archived_at FROM glyph_individual_drafts')).rows[0]
      .archived_at,
  ).toBeNull();
});
test('batch and chunk retries remain idempotent across later days and after completion', async () => {
  const { batch, copies } = await stageBatch(2);
  edge.now += 86_400_000;
  const retried = await api.stageIndividualDrafts('reviewer', {
    batchId: batch.id,
    drafts: copies,
  });
  expect(retried.alreadyStaged).toBe(2);
  expect(retried.stagedCount).toBe(2);
  const reused = await api.startIndividualBatch('reviewer', {
    externalId: batch.externalId,
    organizationId: org,
    leadIds: [leadId(2), leadId(1)],
  });
  expect(reused.id).toBe(batch.id);
  await expect(
    api.startIndividualBatch('reviewer', {
      externalId: batch.externalId,
      organizationId: org,
      leadIds: [leadId(1)],
    }),
  ).rejects.toThrow(/different/);
  await expect(
    api.stageIndividualDrafts('reviewer', {
      batchId: batch.id,
      drafts: [{ ...copies[0], researchSummary: 'different' }],
    }),
  ).rejects.toThrow(/Different copy/);
});
test('missing recipients and changed organization fail without partial drafts or notifications', async () => {
  const batch = await api.startIndividualBatch('reviewer', {
    externalId: randomUUID(),
    organizationId: org,
    leadIds: [leadId(2)],
  });
  await expect(
    api.stageIndividualDrafts('reviewer', {
      batchId: batch.id,
      drafts: [
        {
          leadId: leadId(1),
          steps: [{ subject: 'Hi', body: 'Copy', delayDays: 0 }],
        },
      ],
    }),
  ).rejects.toThrow(/match a Lead/);
  await expect(
    api.startIndividualBatch('reviewer', {
      externalId: randomUUID(),
      organizationId: '00D000000000002AAA',
      leadIds: [leadId(1)],
    }),
  ).rejects.toThrow(/organization changed/);
});
test('anonymous, forged, unverified and non-reviewer access and cross-origin writes are denied', async () => {
  expect((await request('', { user: null })).status).toBe(401);
  expect(
    (await request('', { user: null, headers: { 'x-owner-id': 'reviewer' } }))
      .status,
  ).toBe(401);
  expect((await request('', { user: 'other' })).status).toBe(403);
  expect(
    (
      await request(`/${pendingDraft.id}`, {
        method: 'PATCH',
        body: { revision: 1, steps: pendingDraft.steps },
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  edge.getUser.mockResolvedValue({
    emailAddresses: [
      { emailAddress: reviewer, verification: { status: 'unverified' } },
    ],
  });
  expect((await request('')).status).toBe(403);
});
test('reviewer cannot read or approve an owner-scoped draft belonging to another account', async () => {
  const otherBatch = randomUUID();
  await h.sql(
    'INSERT INTO glyph_individual_batches (id,owner_id,external_id,organization_id,lead_ids) VALUES ($1,$2,$3,$4,$5)',
    [otherBatch, 'other-owner', randomUUID(), org, JSON.stringify([leadId(1)])],
  );
  await h.sql(
    'UPDATE glyph_individual_drafts SET owner_id=$2,batch_id=$3 WHERE id=$1',
    [pendingDraft.id, 'other-owner', otherBatch],
  );
  expect((await request(`/${pendingDraft.id}`)).status).toBe(404);
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(404);
});
test('copy edits increment revision, preserve calendar dates, and invalidate stale approval', async () => {
  const steps = pendingDraft.steps.map((step) => ({
    ...step,
    body: 'Reviewed exact copy',
  }));
  const saved = await request(`/${pendingDraft.id}`, {
    method: 'PATCH',
    body: { revision: 1, steps },
  });
  expect(saved.status).toBe(200);
  expect((await saved.json()).revision).toBe(2);
  const stale = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(stale.status).toBe(409);
  expect((await counts()).enrollments).toBe(0);
});
test('bulk schedule saves every pending three-step draft without approving or sending', async () => {
  const firstSteps = requestedSchedule.map((schedule, index) => ({
    subject: `First ${index + 1}`,
    body: `Original copy ${index + 1}`,
    sendDate: pendingDraft.steps[0].sendDate,
    sendTime: pendingDraft.steps[0].sendTime,
  }));
  await h.sql(
    'UPDATE glyph_individual_drafts SET steps=$2::jsonb WHERE id=$1',
    [pendingDraft.id, JSON.stringify(firstSteps)],
  );
  const secondId = await stageLeadForReview(leadId(2));
  const secondBefore = (await (await request(`/${secondId}`)).json()).draft
    .steps;
  const response = await request('/bulk-schedule', {
    method: 'POST',
    body: { confirm: true, steps: requestedSchedule },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ updatedCount: 2 });
  for (const id of [pendingDraft.id, secondId]) {
    const saved = await (await request(`/${id}`)).json();
    expect(saved.draft.revision).toBe(2);
    expect(
      saved.draft.steps.map(({ sendDate, sendTime }) => ({
        sendDate,
        sendTime,
      })),
    ).toEqual(requestedSchedule);
    expect(
      saved.draft.steps.map(({ subject, body }) => ({ subject, body })),
    ).toEqual(
      id === pendingDraft.id
        ? firstSteps.map(({ subject, body }) => ({ subject, body }))
        : secondBefore.map(({ subject, body }) => ({ subject, body })),
    );
  }
  expect((await counts()).enrollments).toBe(0);
  expect(mocked.send).not.toHaveBeenCalled();
});
test('bulk schedule rejects mixed step counts without changing any draft', async () => {
  const before = pendingDraft.steps;
  const response = await request('/bulk-schedule', {
    method: 'POST',
    body: { confirm: true, steps: requestedSchedule },
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/exactly three/);
  const saved = await (await request(`/${pendingDraft.id}`)).json();
  expect(saved.draft.revision).toBe(1);
  expect(saved.draft.steps).toEqual(before);
});
test('bulk schedule rejects invalid order atomically', async () => {
  const firstSteps = requestedSchedule.map((schedule, index) => ({
    subject: `Step ${index + 1}`,
    body: `Copy ${index + 1}`,
    sendDate: pendingDraft.steps[0].sendDate,
    sendTime: pendingDraft.steps[0].sendTime,
  }));
  await h.sql(
    'UPDATE glyph_individual_drafts SET steps=$2::jsonb WHERE id=$1',
    [pendingDraft.id, JSON.stringify(firstSteps)],
  );
  const response = await request('/bulk-schedule', {
    method: 'POST',
    body: {
      confirm: true,
      steps: [requestedSchedule[0], requestedSchedule[2], requestedSchedule[1]],
    },
  });
  expect(response.status).toBe(409);
  const saved = await (await request(`/${pendingDraft.id}`)).json();
  expect(saved.draft.revision).toBe(1);
  expect(saved.draft.steps).toHaveLength(3);
});
test('bulk step 2 schedule changes only its date across pending drafts', async () => {
  const secondId = await stageLeadForReview(leadId(2));
  for (const id of [pendingDraft.id, secondId]) {
    const current = (await (await request(`/${id}`)).json()).draft.steps;
    const schedule = requestedSchedule.map((item, index) => ({
      ...(current[index] ?? {
        subject: `Added step ${index + 1}`,
        body: `Added copy ${index + 1}`,
      }),
      ...item,
    }));
    await h.sql(
      'UPDATE glyph_individual_drafts SET steps=$2::jsonb WHERE id=$1',
      [id, JSON.stringify(schedule)],
    );
  }
  const before = new Map(
    await Promise.all(
      [pendingDraft.id, secondId].map(async (id) => {
        const value = (await (await request(`/${id}`)).json()).draft;
        return [id, value];
      }),
    ),
  );
  const response = await request('/bulk-step-two-schedule', {
    method: 'POST',
    body: { confirm: true, sendDate: '2027-01-15' },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toEqual({ updatedCount: 2 });
  for (const id of [pendingDraft.id, secondId]) {
    const saved = (await (await request(`/${id}`)).json()).draft;
    const previous = before.get(id);
    expect(saved.revision).toBe(previous.revision + 1);
    expect(saved.steps[0]).toEqual(previous.steps[0]);
    expect(saved.steps[1]).toEqual({
      ...previous.steps[1],
      sendDate: '2027-01-15',
    });
    expect(saved.steps[2]).toEqual(previous.steps[2]);
  }
  expect((await counts()).enrollments).toBe(0);
  expect(mocked.send).not.toHaveBeenCalled();
});
test('bulk step 2 schedule rejects incompatible drafts atomically', async () => {
  const twoStepId = await stageLeadForReview(leadId(2), 2);
  const beforeFirst = (await (await request(`/${pendingDraft.id}`)).json())
    .draft;
  const response = await request('/bulk-step-two-schedule', {
    method: 'POST',
    body: { confirm: true, sendDate: '2027-01-05' },
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/exactly three/);
  const afterFirst = (await (await request(`/${pendingDraft.id}`)).json())
    .draft;
  const afterTwoStep = (await (await request(`/${twoStepId}`)).json()).draft;
  expect(afterFirst).toEqual(beforeFirst);
  expect(afterTwoStep.revision).toBe(1);
  expect(afterTwoStep.steps).toHaveLength(2);
});
test('bulk step 2 schedule requires reviewer, same origin and confirmation', async () => {
  const options = {
    method: 'POST',
    body: { confirm: true, sendDate: '2027-01-05' },
  };
  expect(
    (await request('/bulk-step-two-schedule', { ...options, user: null }))
      .status,
  ).toBe(401);
  expect(
    (
      await request('/bulk-step-two-schedule', {
        ...options,
        user: 'other',
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request('/bulk-step-two-schedule', {
        ...options,
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request('/bulk-step-two-schedule', {
        method: 'POST',
        body: { confirm: false, sendDate: '2027-01-05' },
      })
    ).status,
  ).toBe(400);
  expect((await request(`/${pendingDraft.id}`)).status).toBe(200);
});
test('bulk step 2 schedule leaves approved drafts and enrollments unchanged', async () => {
  const approved = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(approved.status).toBe(200);
  const before = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  const response = await request('/bulk-step-two-schedule', {
    method: 'POST',
    body: { confirm: true, sendDate: '2027-01-05' },
  });
  expect(await response.json()).toEqual({ updatedCount: 0 });
  const after = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  expect(after).toEqual(before);
  expect((await counts()).enrollments).toBe(1);
});
test('bulk signature appends once to every pending email and advances revisions', async () => {
  const secondId = await stageLeadForReview(leadId(2), 1);
  const before = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  const signature = '🚀,\nStacy Bradford\nFounding GTM at Frevana';
  const first = await request('/bulk-signature', {
    method: 'POST',
    body: { confirm: true },
  });
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({
    updatedDraftCount: 2,
    updatedEmailCount: 3,
  });
  for (const id of [pendingDraft.id, secondId]) {
    const saved = (await (await request(`/${id}`)).json()).draft;
    expect(saved.revision).toBe(2);
    for (const step of saved.steps)
      expect(step.body.endsWith(signature)).toBe(true);
    expect(
      saved.steps.map((step) => step.body.replace(`\n\n${signature}`, '')),
    ).toEqual(
      id === pendingDraft.id
        ? before.steps.map((step) => step.body)
        : ['Copy 1'],
    );
  }
  const retry = await request('/bulk-signature', {
    method: 'POST',
    body: { confirm: true },
  });
  expect(await retry.json()).toEqual({
    updatedDraftCount: 0,
    updatedEmailCount: 0,
  });
  expect((await counts()).enrollments).toBe(0);
  expect(mocked.send).not.toHaveBeenCalled();
});
test('bulk signature leaves approved drafts unchanged', async () => {
  const approved = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(approved.status).toBe(200);
  const before = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  const result = await request('/bulk-signature', {
    method: 'POST',
    body: { confirm: true },
  });
  expect(await result.json()).toEqual({
    updatedDraftCount: 0,
    updatedEmailCount: 0,
  });
  const after = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  expect(after.revision).toBe(before.revision);
  expect(after.steps).toEqual(before.steps);
  expect((await counts()).enrollments).toBe(1);
});
test('bulk signature is reviewer-only and rolls back when any email exceeds the limit', async () => {
  const secondId = await stageLeadForReview(leadId(2), 1);
  const [second] = (
    await h.sql('SELECT steps FROM glyph_individual_drafts WHERE id=$1', [
      secondId,
    ])
  ).rows;
  second.steps[0].body = 'x'.repeat(20_000);
  await h.sql(
    'UPDATE glyph_individual_drafts SET steps=$2::jsonb WHERE id=$1',
    [secondId, JSON.stringify(second.steps)],
  );
  const options = { method: 'POST', body: { confirm: true } };
  expect(
    (await request('/bulk-signature', { ...options, user: null })).status,
  ).toBe(401);
  expect(
    (await request('/bulk-signature', { ...options, user: 'other' })).status,
  ).toBe(403);
  expect(
    (
      await request('/bulk-signature', {
        ...options,
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request('/bulk-signature', {
        method: 'POST',
        body: { confirm: false },
      })
    ).status,
  ).toBe(400);
  const response = await request('/bulk-signature', options);
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/too long/);
  expect(
    (await (await request(`/${pendingDraft.id}`)).json()).draft.revision,
  ).toBe(1);
});
test('bulk schedule requires reviewer auth, same origin and explicit confirmation', async () => {
  const options = {
    method: 'POST',
    body: { confirm: true, steps: requestedSchedule },
  };
  expect(
    (await request('/bulk-schedule', { ...options, user: null })).status,
  ).toBe(401);
  expect(
    (await request('/bulk-schedule', { ...options, user: 'other' })).status,
  ).toBe(403);
  expect(
    (
      await request('/bulk-schedule', {
        ...options,
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request('/bulk-schedule', {
        method: 'POST',
        body: { confirm: false, steps: requestedSchedule },
      })
    ).status,
  ).toBe(400);
  expect((await request(`/${pendingDraft.id}`)).status).toBe(200);
});
test('bulk scheduling leaves approved drafts and their enrollment snapshot unchanged', async () => {
  const approved = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(approved.status).toBe(200);
  const before = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  const result = await request('/bulk-schedule', {
    method: 'POST',
    body: { confirm: true, steps: requestedSchedule },
  });
  expect(await result.json()).toEqual({ updatedCount: 0 });
  const after = (await (await request(`/${pendingDraft.id}`)).json()).draft;
  expect(after.revision).toBe(before.revision);
  expect(after.steps).toEqual(before.steps);
  expect((await counts()).enrollments).toBe(1);
});
test('approval of current revision creates one exact scheduled enrollment and is retry-safe', async () => {
  const send = () =>
    request(`/${pendingDraft.id}/approve`, {
      method: 'POST',
      body: { revision: 1, permissionConfirmed: true },
    });
  const responses = await Promise.all([send(), send()]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  expect((await counts()).enrollments).toBe(1);
  const rows = (await h.sql('SELECT * FROM glyph_sequence_enrollments')).rows;
  expect(rows[0].steps[0].body).toBe('Copy approved only by human');
  expect(rows[0].steps[0].scheduledAt).toBe('2027-01-02T12:31:00.000Z');
  expect(rows[0].steps[1].scheduledAt).toBe('2027-01-04T12:31:00.000Z');
  expect(rows[0].mailbox_email).toBe(reviewer);
  expect(
    (
      await request(`/${pendingDraft.id}`, {
        method: 'PATCH',
        body: { revision: 1, steps: pendingDraft.steps },
      })
    ).status,
  ).toBe(409);
});
test.each(['expired', 'out-of-order'])(
  'approval rejects an %s schedule before Salesforce or mailbox preflight',
  async (scenario) => {
    if (scenario === 'expired') edge.now = Date.UTC(2027, 0, 2, 13);
    else {
      const steps = pendingDraft.steps.map((step) => ({ ...step }));
      steps[1].sendDate = steps[0].sendDate;
      steps[1].sendTime = '07:30';
      await h.sql('UPDATE glyph_individual_drafts SET steps=$1 WHERE id=$2', [
        JSON.stringify(steps),
        pendingDraft.id,
      ]);
    }
    edge.proxy.mockClear();
    mocked.prepare.mockClear();
    const response = await request(`/${pendingDraft.id}/approve`, {
      method: 'POST',
      body: { revision: 1, permissionConfirmed: true },
    });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/future and in step order/);
    expect(edge.proxy).not.toHaveBeenCalled();
    expect(mocked.prepare).not.toHaveBeenCalled();
    expect((await counts()).enrollments).toBe(0);
  },
);
test('valid approval overlaps independent preflights without reauthorizing the same reviewer', async () => {
  let mailboxStarted = false;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  mocked.prepare.mockImplementationOnce(async (ownerId) => {
    mailboxStarted = true;
    await gate;
    return {
      ownerId,
      mailboxEmail: reviewer,
      publicOrigin: 'https://glyph.example',
    };
  });
  edge.proxy.mockImplementation(async (integration, path, options) => {
    if (integration === 'salesforce' && path.includes('/query?')) {
      expect(mailboxStarted).toBe(true);
      expect((await counts()).enrollments).toBe(0);
      release();
    }
    return provider(integration, path, options);
  });
  edge.getUser.mockClear();
  try {
    const response = await request(`/${pendingDraft.id}/approve`, {
      method: 'POST',
      body: { revision: 1, permissionConfirmed: true },
    });
    expect(response.status).toBe(200);
    expect(edge.getUser).toHaveBeenCalledTimes(2);
    expect((await counts()).enrollments).toBe(1);
  } finally {
    release();
  }
});
test('a schedule expiring during provider preflight still rejects under the enrollment lock', async () => {
  mocked.prepare.mockImplementationOnce(async (ownerId) => {
    edge.now = Date.UTC(2027, 0, 2, 13);
    return {
      ownerId,
      mailboxEmail: reviewer,
      publicOrigin: 'https://glyph.example',
    };
  });
  const response = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/future and in step order/);
  expect((await counts()).enrollments).toBe(0);
});
test('a revision changed during provider preflight cannot enroll the earlier snapshot', async () => {
  mocked.prepare.mockImplementationOnce(async (ownerId) => {
    await h.sql(
      'UPDATE glyph_individual_drafts SET revision=revision+1 WHERE id=$1',
      [pendingDraft.id],
    );
    return {
      ownerId,
      mailboxEmail: reviewer,
      publicOrigin: 'https://glyph.example',
    };
  });
  const response = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(response.status).toBe(409);
  expect((await counts()).enrollments).toBe(0);
});
test('approval revalidates Salesforce opt-out, email and timezone and requires consent', async () => {
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: false },
      })
    ).status,
  ).toBe(400);
  leadRows[0].HasOptedOutOfEmail = true;
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(409);
  leadRows[0].HasOptedOutOfEmail = false;
  leadRows[0].Email = 'changed@example.invalid';
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(409);
  leadRows[0].Email = pendingDraft.email;
  leadRows[0].City = 'San Francisco';
  leadRows[0].State = 'CA';
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(409);
  expect((await counts()).enrollments).toBe(0);
});
test('incomplete batches and Preview cannot be approved', async () => {
  const { batch } = await stageBatch(1, false);
  const [draft] = (
    await h.sql('SELECT id FROM glyph_individual_drafts WHERE batch_id=$1', [
      batch.id,
    ])
  ).rows;
  expect(
    (
      await request(`/${draft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(409);
  const { SequenceError } =
    await import('../../artifacts/api-server/src/lib/sequences.ts');
  mocked.prepare.mockRejectedValueOnce(
    new SequenceError(409, 'Unavailable in Preview.'),
  );
  expect(
    (
      await request(`/${pendingDraft.id}/approve`, {
        method: 'POST',
        body: { revision: 1, permissionConfirmed: true },
      })
    ).status,
  ).toBe(409);
  expect((await counts()).enrollments).toBe(0);
});

test('notifications are claimed once, contain no lead copy, and never retry uncertain external writes', async () => {
  const { deliverIndividualReviewNotification } =
    await import('../../artifacts/api-server/src/lib/individual-sequence-notifications.ts');
  const { db, glyphIndividualNotifications } = await import('@workspace/db');
  const rows = await db.select().from(glyphIndividualNotifications);
  const email = rows.find((row) => row.channel === 'email');
  const slack = rows.find((row) => row.channel === 'slack');
  await Promise.all([
    deliverIndividualReviewNotification(email),
    deliverIndividualReviewNotification(email),
  ]);
  expect(mocked.send).toHaveBeenCalledTimes(1);
  const payload = JSON.parse(mocked.send.mock.calls[0][2].body);
  const decoded = Buffer.from(payload.raw, 'base64url').toString();
  expect(decoded).toContain('stacy@frevana.com');
  expect(decoded).not.toContain('lead1@example.invalid');
  expect(decoded).not.toContain('Copy approved only by human');
  mocked.slack.mockRejectedValueOnce(
    new Error('Connection lost after submission'),
  );
  await deliverIndividualReviewNotification(slack);
  expect(mocked.slack).toHaveBeenCalledTimes(1);
  const [uncertain] = (
    await db.select().from(glyphIndividualNotifications)
  ).filter((row) => row.id === slack.id);
  expect(uncertain.status).toBe('uncertain');
  await deliverIndividualReviewNotification(uncertain);
  expect(mocked.slack).toHaveBeenCalledTimes(1);
  expect((await counts()).enrollments).toBe(0);
});

test('a crash after Gmail submission reconciles by message id instead of resending', async () => {
  const { deliverIndividualReviewNotification } =
    await import('../../artifacts/api-server/src/lib/individual-sequence-notifications.ts');
  const { db, glyphIndividualNotifications } = await import('@workspace/db');
  await h.sql(
    "UPDATE glyph_individual_notifications SET status='sending' WHERE channel='email'",
  );
  const row = (await db.select().from(glyphIndividualNotifications)).find(
    (item) => item.channel === 'email',
  );
  mocked.find.mockResolvedValueOnce('confirmed-after-crash');
  await deliverIndividualReviewNotification(row);
  expect(mocked.send).not.toHaveBeenCalled();
  const saved = (await db.select().from(glyphIndividualNotifications)).find(
    (item) => item.id === row.id,
  );
  expect(saved.status).toBe('sent');
  expect(saved.providerId).toBe('confirmed-after-crash');
});

test('current Salesforce opt-outs and timezone changes stop approved individuals before any Gmail request', async () => {
  const approved = await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  expect(approved.status).toBe(200);
  const { db, glyphSequenceEnrollments } = await import('@workspace/db');
  const [enrollment] = await db.select().from(glyphSequenceEnrollments);
  leadRows[0].HasOptedOutOfEmail = true;
  const { dispatchSequenceEnrollment } =
    await import('../../artifacts/api-server/src/lib/sequence-dispatch.ts');
  await expect(dispatchSequenceEnrollment(enrollment)).rejects.toThrow();
  leadRows[0].HasOptedOutOfEmail = false;
  leadRows[0].City = 'San Francisco';
  leadRows[0].State = 'CA';
  await expect(dispatchSequenceEnrollment(enrollment)).rejects.toThrow(
    /timezone changed/,
  );
  expect(mocked.send).not.toHaveBeenCalled();
});

test('future individual steps keep the reviewed absolute schedule when the enrollment advances', async () => {
  await request(`/${pendingDraft.id}/approve`, {
    method: 'POST',
    body: { revision: 1, permissionConfirmed: true },
  });
  const { db, glyphSequenceEnrollments } = await import('@workspace/db');
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='processing',claimed_at=$1",
    [new Date(Date.now()).toISOString()],
  );
  const [enrollment] = await db.select().from(glyphSequenceEnrollments);
  const { finishEnrollment } =
    await import('../../artifacts/api-server/src/lib/sequence-dispatch.ts');
  const { sequenceStepDelay } =
    await import('../../artifacts/api-server/src/lib/sequence-step-timing.ts');
  const expected = Date.parse(enrollment.steps[1].scheduledAt);
  await finishEnrollment(
    enrollment,
    'active',
    null,
    1,
    sequenceStepDelay(enrollment.steps[1]),
  );
  const [saved] = await db.select().from(glyphSequenceEnrollments);
  expect(saved.nextAt.getTime()).toBe(expected);
  expect(saved.nextStep).toBe(1);
});
