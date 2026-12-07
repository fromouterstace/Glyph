import { beforeAll, afterAll, afterEach, expect, test } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  mailbox,
  defaultProvider,
  gmailConnections,
} from './helpers/service-harness.mjs';
import { fixtureId } from '../lib/database-fixture.mjs';
import {
  MAX_SEQUENCE_SENDS_PER_ROLLING_DAY,
  sequenceSendPacingDelay,
} from '../../artifacts/api-server/src/lib/sequence-send-pacing.ts';
import { MAX_SEQUENCE_LIFETIME_ENROLLMENTS } from '../../artifacts/api-server/src/lib/sequence-enrollment.ts';

let h;
let owner;
let runBatch;
let claim;
let assignVariant;
let sendCount = 0;
let sendMode = 'ok';
let reply = null;
let sentMime = '';
let metadataMode = 'ok';
let replySearchMode = 'ok';
const sentMessages = new Map();
const sentRequests = [];
const copy = [
  {
    subject: 'Sequence introduction',
    body: 'First prepared email',
    delayHours: 0,
  },
  {
    subject: 'Sequence follow-up',
    body: 'Second prepared email',
    delayHours: 24,
  },
];

test('sequence pacing allows 1,500 rolling-day attempts without relaxing minute guards', () => {
  expect(MAX_SEQUENCE_SENDS_PER_ROLLING_DAY).toBe(1500);
  expect(sequenceSendPacingDelay(1499, 0, 0)).toBe(0);
  expect(sequenceSendPacingDelay(1500, 0, 0)).toBe(3_600_000);
  expect(sequenceSendPacingDelay(1499, 1, 0)).toBe(60_000);
  expect(sequenceSendPacingDelay(1499, 0, 1)).toBe(60_000);
});

test('sequence worker diagnostics report due-queue stalls without personal data', async () => {
  const { createSequenceWorkerObserver } =
    await import('../../artifacts/api-server/src/lib/sequence-worker-observability.ts');
  const events = [];
  const observer = createSequenceWorkerObserver({
    info: (fields, message) => events.push({ level: 'info', fields, message }),
    warn: (fields, message) => events.push({ level: 'warn', fields, message }),
  });
  const summary = {
    dueQueueTotal: 53,
    dueCandidates: 5,
    claimed: 0,
    dispatchesCompleted: 0,
    deferred: 5,
    held: 0,
    phaseCounts: { 'Gmail reply search': 5 },
  };
  observer.started(60_000);
  observer.runStarted(1_000);
  observer.batchFinished(summary, 20, 1_000);
  observer.runStarted(301_001);
  observer.batchFinished(summary, 20, 301_001);
  observer.runStarted(500_000);
  observer.overdue(681_000);
  const outcomes = events.map(({ fields }) => fields.outcome);
  expect(outcomes).toContain('started');
  expect(outcomes).toContain('no_claims');
  expect(outcomes).toContain('due_queue_no_progress');
  expect(outcomes).toContain('run_overdue');
  expect(
    events.find(({ fields }) => fields.outcome === 'due_queue_no_progress')
      ?.fields,
  ).toMatchObject({ worker: 'sequences', dueQueueTotal: 53 });
  expect(JSON.stringify(events)).not.toMatch(
    /ownerId|recipient|email|subject|body|token|providerUrl/i,
  );
});

beforeAll(async () => {
  h = await serviceHarness();
  owner = h.identity();
  edge.now = new Date().getTime();
  ({ runSequenceBatch: runBatch, claimSequenceEnrollment: claim } =
    await import('../../artifacts/api-server/src/lib/sequence-worker.ts'));
  ({ assignExperimentVariant: assignVariant } =
    await import('../../artifacts/api-server/src/lib/sequence-enrollment.ts'));
  edge.proxy.mockImplementation((_id, path, options) => {
    if (path.endsWith('/messages/send')) {
      const payload = JSON.parse(options.body);
      sentMime = Buffer.from(payload.raw, 'base64url').toString();
      sendCount++;
      if (sendMode === 'throw')
        throw new Error('Interrupted provider response');
      if (sendMode === 'reject') return json({}, 400);
      const id = `sequence-sent-${sendCount}`;
      const threadId = payload.threadId ?? `thread-${id}`;
      sentRequests.push(payload);
      sentMessages.set(id, {
        id,
        threadId,
        payload: {
          headers: [
            {
              name: 'Message-ID',
              value: sentMime.match(/Message-ID: ([^\r\n]+)/)[1],
            },
            { name: 'From', value: mailbox },
            { name: 'To', value: sentMime.match(/To: ([^\r\n]+)/)[1] },
          ],
        },
      });
      return json({ id, threadId });
    }
    const metadataId = path.match(/\/messages\/(sequence-sent-\d+)\?/);
    if (metadataId) {
      return sequenceMetadata(metadataId[1]);
    }
    if (path.includes('/messages?')) {
      if (replySearchMode === 'throw')
        throw new Error('PRIVATE_PROVIDER_DETAIL');
      return json({
        messages: reply ? [{ id: reply.id }] : [],
        ...(sendMode === 'partial' ? { nextPageToken: 'more' } : {}),
      });
    }
    if (reply && path.includes(`/messages/${reply.id}?`)) return json(reply);
    return defaultProvider(_id, path, options);
  });
});
function sequenceMetadata(id) {
  const original = sentMessages.get(id);
  if (metadataMode === 'unavailable') return json({}, 503);
  if (metadataMode === 'wrong-id') return json({ ...original, id: 'wrong-id' });
  if (metadataMode === 'missing-thread')
    return json({ ...original, threadId: null });
  if (metadataMode === 'wrong-reference')
    return json({
      ...original,
      payload: {
        headers: [{ name: 'Message-ID', value: '<unrelated@example.invalid>' }],
      },
    });
  return json(original);
}

afterEach(async () => {
  await h.sql("UPDATE glyph_sequences SET status='paused' WHERE owner_id=$1", [
    owner,
  ]);
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='cancelled' WHERE owner_id=$1",
    [owner],
  );
  sendMode = 'ok';
  metadataMode = 'ok';
  replySearchMode = 'ok';
  sentMessages.clear();
  sentRequests.length = 0;
  reply = null;
  edge.connections.mockReset().mockResolvedValue(gmailConnections());
});
afterAll(async () => {
  await h?.close();
});

test('sequence creation remains available after 500 sequences already exist', async () => {
  const cappedOwner = h.identity();
  await h.sql(
    `INSERT INTO glyph_sequences (id, owner_id, name, steps, status)
     SELECT 'sequence-limit-' || i::text, $1, 'Limit fixture', $2::jsonb, 'paused'
     FROM generate_series(1, $3::integer) AS generated(i)`,
    [cappedOwner, JSON.stringify(copy), 500],
  );
  const created = await h.request('/sequences', {
    user: cappedOwner,
    method: 'POST',
    body: { name: 'Beyond the former limit', steps: copy },
  });
  expect(created.status).toBe(201);
  const total = await h.sql(
    'SELECT count(*) AS total FROM glyph_sequences WHERE owner_id=$1',
    [cappedOwner],
  );
  expect(Number(total.rows[0].total)).toBe(501);
});

const request = (path, options = {}) =>
  h.request(path, { user: owner, ...options });
async function setup(steps = copy) {
  const contactId = fixtureId();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
    VALUES($1,$2,'Sequence','Recipient',$3,'example.invalid')`,
    [contactId, owner, `${contactId}@example.invalid`],
  );
  const response = await request('/sequences', {
    method: 'POST',
    body: { name: 'Regression sequence', steps },
  });
  expect(response.status).toBe(201);
  const sequence = await response.json();
  expect(sequence.status).toBe('paused');
  await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: { status: 'active' },
  });
  const enrolled = await request(`/sequences/${sequence.id}/enroll`, {
    method: 'POST',
    body: { contactIds: [contactId] },
  });
  expect(enrolled.status).toBe(200);
  expect(await enrolled.json()).toEqual({ enrolled: 1, skipped: 0 });
  const [enrollment] = (
    await h.sql(
      'SELECT * FROM glyph_sequence_enrollments WHERE sequence_id=$1',
      [sequence.id],
    )
  ).rows;
  return { sequence, enrollment, contactId };
}
async function due(id) {
  await h.sql('UPDATE glyph_sequence_enrollments SET next_at=$1 WHERE id=$2', [
    new Date(edge.now - 1000),
    id,
  ]);
}
const stored = async (id) =>
  (await h.sql('SELECT * FROM glyph_sequence_enrollments WHERE id=$1', [id]))
    .rows[0];

test('sequence lifetime capacity is 2,000 including cancelled history', async () => {
  const { sequence } = await setup();
  const marker = fixtureId();
  const historical = MAX_SEQUENCE_LIFETIME_ENROLLMENTS - 2;
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
     SELECT 'capacity-contact-' || $2 || '-' || i::text,$1,'Capacity','Recipient',
       $2 || '-' || i::text || '@example.invalid','example.invalid'
     FROM generate_series(1,$3::integer) AS generated(i)`,
    [owner, marker, historical],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments(id,owner_id,sequence_id,contact_email,contact_name,mailbox_email,origin,steps,status,next_at)
     SELECT 'capacity-enrollment-' || $3 || '-' || i::text,$1,$2,
       $3 || '-' || i::text || '@example.invalid','Capacity Recipient',$4,
       'https://glyph.example',$5::jsonb,'cancelled','2027-01-03T15:31:00Z'
     FROM generate_series(1,$6::integer) AS generated(i)`,
    [owner, sequence.id, marker, mailbox, JSON.stringify(copy), historical],
  );
  const recipients = await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
     SELECT 'capacity-new-' || $2 || '-' || i::text,$1,'New','Recipient',
       'new-' || $2 || '-' || i::text || '@example.invalid','example.invalid'
     FROM generate_series(1,2) AS generated(i)
     RETURNING id`,
    [owner, marker],
  );
  const enroll = (contactId) =>
    request(`/sequences/${sequence.id}/enroll`, {
      method: 'POST',
      body: { contactIds: [contactId] },
    });
  const atLimit = await enroll(recipients.rows[0].id);
  expect(atLimit.status).toBe(200);
  expect(await atLimit.json()).toEqual({ enrolled: 1, skipped: 0 });
  const overLimit = await enroll(recipients.rows[1].id);
  expect(overLimit.status).toBe(409);
  expect((await overLimit.json()).error).toBe(
    'Each sequence supports at most 2,000 enrollments, including history.',
  );
});

test('copy experiment assignment chooses one frozen variant per enrollment', () => {
  const step = {
    subject: 'A subject',
    body: 'A body',
    delayHours: 0,
    experimentId: fixtureId(),
    variantB: { subject: 'B subject', body: 'B body' },
  };
  const variantA = assignVariant([step], () => 'A')[0];
  const variantB = assignVariant([step], () => 'B')[0];
  expect(variantA).toMatchObject({
    subject: 'A subject',
    experimentId: step.experimentId,
    experimentVariant: 'A',
  });
  expect(variantA).not.toHaveProperty('variantB');
  expect(variantB).toMatchObject({
    subject: 'B subject',
    experimentId: step.experimentId,
    experimentVariant: 'B',
  });
  expect(variantB).not.toHaveProperty('variantB');
});

test('enrollment resolves only the selected copy while preserving assignment metadata', async () => {
  const { renderSequenceSteps } =
    await import('../../artifacts/api-server/src/lib/sequence-personalization.ts');
  const template = [
    {
      subject: '{{First name}}',
      body: 'A message',
      delayHours: 0,
      experimentId: fixtureId(),
      variantB: { subject: '{{Lead.Missing__c}}', body: 'B message' },
    },
  ];
  const fields = {
    firstName: 'Ada',
    lastName: '',
    fullName: 'Ada',
    company: '',
    email: 'ada@example.invalid',
  };
  const [snapshot] = renderSequenceSteps(
    assignVariant(template, () => 'A'),
    fields,
  );
  expect(snapshot).toMatchObject({
    subject: 'Ada',
    experimentVariant: 'A',
    experimentId: template[0].experimentId,
  });
  expect(snapshot).not.toHaveProperty('variantB');
  expect(() =>
    renderSequenceSteps(
      assignVariant(template, () => 'B'),
      fields,
    ),
  ).toThrow('Missing Missing__c');
});

test('sequence validation supports one shared experiment across every step', async () => {
  const response = await request('/sequences', {
    method: 'POST',
    body: {
      name: 'Two tests',
      steps: [
        {
          subject: 'A',
          body: 'A',
          delayHours: 0,
          variantB: { subject: 'B', body: 'B' },
        },
        {
          subject: 'A2',
          body: 'A2',
          delayHours: 1,
          variantB: { subject: 'B2', body: 'B2' },
        },
      ],
    },
  });
  expect(response.status).toBe(201);
  const sequence = await response.json();
  expect(sequence.steps[0].experimentId).toBeTruthy();
  expect(sequence.steps[1].experimentId).toBe(sequence.steps[0].experimentId);
});

const fullExperiment = [
  {
    ...copy[0],
    body: 'A introduction',
    variantB: { subject: 'B introduction', body: 'B introduction' },
  },
  {
    ...copy[1],
    body: 'A follow-up',
    variantB: { subject: 'Ignored B follow-up', body: 'B follow-up' },
  },
];
async function addExperimentContact() {
  const id = fixtureId();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
     VALUES($1,$2,'Sequence','Recipient',$3,'example.invalid')`,
    [id, owner, `${id}@example.invalid`],
  );
  return id;
}

test('a recipient is assigned once and uses the same variant even on legacy shared-copy steps', () => {
  expect(
    assignVariant(copy, () => {
      throw new Error('Untested sequences must not allocate a variant');
    }),
  ).toEqual(copy);
  expect(() => assignVariant([fullExperiment[0]])).toThrow(
    'initialize its A/B test',
  );
  for (const variant of ['A', 'B']) {
    let picks = 0;
    const id = fixtureId();
    const steps = fullExperiment.map((step) => ({ ...step, experimentId: id }));
    const assigned = assignVariant([...steps, copy[1]], () => {
      picks++;
      return variant;
    });
    expect(picks).toBe(1);
    expect(assigned.map((step) => step.experimentVariant)).toEqual([
      variant,
      variant,
      variant,
    ]);
    expect(assigned.map((step) => step.experimentId)).toEqual([id, id, id]);
    expect(assigned[0].body).toBe(`${variant} introduction`);
    expect(assigned[1].body).toBe(`${variant} follow-up`);
    expect(assigned[2].body).toBe(copy[1].body);
    expect(assigned.every((step) => !step.variantB)).toBe(true);
  }
});

test('separate and concurrent enrollments remain balanced and duplicate requests do not consume assignments', async () => {
  const { sequence, enrollment, contactId } = await setup(fullExperiment);
  const first = (await stored(enrollment.id)).steps[0].experimentVariant;
  const secondId = await addExperimentContact();
  const enroll = (contactIds) =>
    request(`/sequences/${sequence.id}/enroll`, {
      method: 'POST',
      body: { contactIds },
    });
  expect((await enroll([secondId])).status).toBe(200);
  const load = async () =>
    (
      await h.sql(
        'SELECT steps FROM glyph_sequence_enrollments WHERE sequence_id=$1 ORDER BY created_at,id',
        [sequence.id],
      )
    ).rows;
  const pair = await load();
  expect(pair).toHaveLength(2);
  expect(
    pair.filter((row) => row.steps[0].experimentVariant === first),
  ).toHaveLength(1);
  const additional = await Promise.all(
    Array.from({ length: 6 }, addExperimentContact),
  );
  const responses = await Promise.all(
    additional.map((id) => enroll([contactId, id])),
  );
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ enrolled: 1, skipped: 1 });
  }
  expect(await (await enroll([contactId, secondId])).json()).toEqual({
    enrolled: 0,
    skipped: 2,
  });
  const batch = await Promise.all(
    Array.from({ length: 2 }, addExperimentContact),
  );
  expect(await (await enroll([...batch, contactId])).json()).toEqual({
    enrolled: 2,
    skipped: 1,
  });
  const all = await load();
  expect(all).toHaveLength(10);
  expect(
    all.filter((row) => row.steps[0].experimentVariant === 'A'),
  ).toHaveLength(5);
  expect(
    all.filter((row) => row.steps[0].experimentVariant === 'B'),
  ).toHaveLength(5);
  for (const row of all)
    expect(row.steps[1].experimentVariant).toBe(row.steps[0].experimentVariant);
  const detail = await (await request(`/sequences/${sequence.id}`)).json();
  expect(
    detail.enrollments.find((e) => e.id === enrollment.id).experimentVariant,
  ).toBe(first);
  const analytics = await (
    await request(`/sequences/${sequence.id}/analytics`)
  ).json();
  expect(analytics.experiments).toHaveLength(2);
  for (const experiment of analytics.experiments) {
    expect(experiment.variantA.assigned).toBe(5);
    expect(experiment.variantB.assigned).toBe(5);
    expect(experiment.current).toBe(true);
  }
});

test('failed personalization rolls back enrollment without consuming the balancing position', async () => {
  const steps = fullExperiment.map((step) => ({
    ...step,
    body: '{{First name}}',
    variantB: { ...step.variantB, body: '{{First name}}' },
  }));
  const { sequence, enrollment } = await setup(steps);
  const first = (await stored(enrollment.id)).steps[0].experimentVariant;
  const missing = await addExperimentContact();
  await h.sql(
    "UPDATE glyph_contacts SET first_name='',last_name='' WHERE id=$1",
    [missing],
  );
  const valid = await addExperimentContact();
  const enroll = (ids) =>
    request(`/sequences/${sequence.id}/enroll`, {
      method: 'POST',
      body: { contactIds: ids },
    });
  expect((await enroll([valid, missing])).status).toBe(409);
  expect((await enroll([valid])).status).toBe(200);
  const rows = (
    await h.sql(
      'SELECT steps FROM glyph_sequence_enrollments WHERE sequence_id=$1',
      [sequence.id],
    )
  ).rows;
  expect(rows).toHaveLength(2);
  expect(
    rows.filter((row) => row.steps[0].experimentVariant === first),
  ).toHaveLength(1);
});

test('editing any step versions the entire experiment while preserving enrolled snapshots', async () => {
  const { sequence, enrollment } = await setup(fullExperiment);
  const snapshot = (await stored(enrollment.id)).steps;
  const save = (steps) =>
    request(`/sequences/${sequence.id}`, {
      method: 'PATCH',
      body: { steps },
    });
  const unchanged = await (await save(fullExperiment)).json();
  expect(unchanged.steps[0].experimentId).toBe(sequence.steps[0].experimentId);
  const changedCopy = fullExperiment.map((step, index) =>
    index === 1
      ? { ...step, variantB: { ...step.variantB, body: 'Changed B follow-up' } }
      : step,
  );
  const changed = await (await save(changedCopy)).json();
  expect(changed.steps[0].experimentId).not.toBe(
    sequence.steps[0].experimentId,
  );
  expect(changed.steps[1].experimentId).toBe(changed.steps[0].experimentId);
  expect((await stored(enrollment.id)).steps).toEqual(snapshot);
  const reorderedResponse = await save(
    [...changedCopy].reverse().map((step) => ({
      ...step,
      delayHours: 1,
    })),
  );
  expect(reorderedResponse.status).toBe(200);
  const reordered = await reorderedResponse.json();
  expect(reordered.steps[0].experimentId).not.toBe(
    changed.steps[0].experimentId,
  );
  const fewer = await (await save([changedCopy[0]])).json();
  expect(fewer.steps[0].experimentId).not.toBe(reordered.steps[0].experimentId);
});

test('worker sends the frozen whole-sequence variant and keeps its subject and thread', async () => {
  const { enrollment } = await setup(fullExperiment);
  const snapshot = (await stored(enrollment.id)).steps;
  for (let index = 0; index < 2; index++) {
    edge.now += 24 * 3_600_000 + 1;
    await due(enrollment.id);
    const batch = await runBatch();
    expect(batch).toMatchObject({
      dueQueueTotal: 1,
      dueCandidates: 1,
      claimed: 1,
      dispatchesCompleted: 1,
      deferred: 0,
      held: 0,
    });
    expect(sentMime).toContain(
      Buffer.from(snapshot[index].body).toString('base64'),
    );
    expect(snapshot[index].body).toBe(
      `${snapshot[0].experimentVariant} ${index === 0 ? 'introduction' : 'follow-up'}`,
    );
    expect(sentMime).toContain(
      Buffer.from(snapshot[0].subject).toString('base64'),
    );
  }
  expect(sentRequests).toHaveLength(2);
  expect(sentRequests[1].threadId).toBe([...sentMessages.values()][0].threadId);
  expect((await stored(enrollment.id)).status).toBe('completed');
});

test('unchanged JSONB copy preserves experiment version; edited copy starts another', async () => {
  const steps = [
    {
      ...copy[0],
      variantB: { subject: 'Alternative', body: 'Alternative body' },
    },
  ];
  const { sequence } = await setup(steps);
  const id = sequence.steps[0].experimentId;
  const save = (data) =>
    request(`/sequences/${sequence.id}`, {
      method: 'PATCH',
      body: data,
    });
  const unchanged = await save({ name: 'Renamed', steps });
  expect(unchanged.status).toBe(200);
  expect((await unchanged.json()).steps[0].experimentId).toBe(id);
  const changed = await save({
    steps: [
      { ...steps[0], variantB: { subject: 'Edited B', body: 'Edited B' } },
    ],
  });
  expect((await changed.json()).steps[0].experimentId).not.toBe(id);
  const disabled = await save({ steps: [copy[0]] });
  expect((await disabled.json()).steps[0]).not.toHaveProperty('experimentId');
});

test('analytics includes ordinary sequences and excludes unconfirmed sends', async () => {
  const { sequence, enrollment } = await setup([copy[0]]);
  const url = `/sequences/${sequence.id}/analytics`;
  expect((await h.request(url)).status).toBe(401);
  const initial = await (await request(url)).json();
  expect(initial.total).toMatchObject({ assigned: 1, sent: 0, pixelLoads: 0 });
  expect(initial.steps[0]).toMatchObject({
    step: 1,
    metrics: { assigned: 1, sent: 0 },
  });
  expect(initial.experiments).toEqual([]);
  edge.now += 61_000;
  await due(enrollment.id);
  sendMode = 'reject';
  await runBatch();
  const rejected = await (await request(url)).json();
  expect(rejected.total.sent).toBe(0);
  expect(rejected.steps[0].metrics.sent).toBe(0);
  edge.now += 61_000;
});

test('copy tests send frozen variant and expose owner-only signal aggregates', async () => {
  const { sequence, enrollment } = await setup([
    {
      subject: 'Variant A subject',
      body: 'Variant A body https://example.invalid/a',
      delayHours: 0,
      variantB: {
        subject: 'Variant B subject',
        body: 'Variant B body https://example.invalid/b',
      },
    },
  ]);
  const snapshot = (await stored(enrollment.id)).steps;
  const assigned = snapshot[0].experimentVariant;
  expect(['A', 'B']).toContain(assigned);
  expect(snapshot[0].experimentId).toBe(sequence.steps[0].experimentId);
  expect(snapshot[0].subject).toBe(`Variant ${assigned} subject`);
  await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: {
      steps: [
        {
          subject: 'Edited subject',
          body: 'Edited body',
          delayHours: 0,
          variantB: { subject: 'New B', body: 'New B body' },
        },
      ],
    },
  });
  expect((await stored(enrollment.id)).steps).toEqual(snapshot);
  await due(enrollment.id);
  const before = sendCount;
  await runBatch();
  expect(sendCount).toBe(before + 1);
  expect(sentMime).toContain(
    Buffer.from(snapshot[0].subject).toString('base64'),
  );
  const [message] = (
    await h.sql(
      `SELECT m.id, m.pixel_token, l.token FROM glyph_sequence_attempts a
       JOIN glyph_messages m ON m.id=a.message_id
       JOIN glyph_links l ON l.message_id=m.id WHERE a.enrollment_id=$1`,
      [enrollment.id],
    )
  ).rows;
  await h.request(`/t/${message.pixel_token}.gif`);
  await h.request(`/l/${message.token}`, { redirect: 'manual' });
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,'reply','fixture',$1)",
    [fixtureId(), message.id],
  );
  for (const type of ['open', 'click', 'reply']) {
    await h.sql(
      "INSERT INTO glyph_events(id,message_id,type,automated,source,fingerprint) VALUES($1,$2,$3,true,'fixture',$1)",
      [fixtureId(), message.id, type],
    );
  }
  // Multiple requests/replies count as one message-level signal.
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,'click','fixture',$1)",
    [fixtureId(), message.id],
  );
  const response = await request(`/sequences/${sequence.id}/analytics`);
  expect(response.status).toBe(200);
  const { experiments, total, steps } = await response.json();
  expect(total).toMatchObject({
    assigned: 1,
    sent: 1,
    replies: 1,
    messagesWithClicks: 1,
    pixelLoads: 2,
  });
  expect(steps[0].metrics).toEqual(total);
  const test = experiments.find(
    (experiment) => experiment.experimentId === sequence.steps[0].experimentId,
  );
  expect(test[assigned === 'A' ? 'variantA' : 'variantB']).toMatchObject({
    assigned: 1,
    sent: 1,
    replies: 1,
    messagesWithClicks: 1,
    pixelLoads: 2,
    messagesWithPixelLoads: 1,
  });
  expect(
    (
      await h.request(`/sequences/${sequence.id}/analytics`, {
        user: h.identity(),
      })
    ).status,
  ).toBe(404);
  edge.now += 61_000;
});

test('shutdown stops new claims and archiving cancels already-claimed pending work', async () => {
  const before = sendCount;
  const { sequence, enrollment } = await setup();
  await due(enrollment.id);
  await runBatch(edge.now, () => true);
  expect((await stored(enrollment.id)).status).toBe('active');
  const claimed = await claim(owner, enrollment.id, edge.now);
  await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: { status: 'archived' },
  });
  const dispatch =
    await import('../../artifacts/api-server/src/lib/sequence-dispatch.ts');
  await dispatch.dispatchSequenceEnrollment(claimed);
  expect((await stored(enrollment.id)).status).toBe('cancelled');
  expect(sendCount).toBe(before);
  expect(
    (
      await request(`/sequences/${sequence.id}`, {
        method: 'PATCH',
        body: { status: 'active' },
      })
    ).status,
  ).toBe(409);
});

test('sequence routes enforce authentication, origin and account ownership', async () => {
  expect((await h.request('/sequences')).status).toBe(401);
  const { sequence } = await setup();
  const shared = await h.request(`/sequences/${sequence.id}`, {
    user: h.identity(),
  });
  expect(shared.status).toBe(200);
  expect((await shared.json()).sequence).toMatchObject({
    id: sequence.id,
    canEdit: false,
  });
  const viewer = h.identity();
  const sharedList = await (
    await h.request('/sequences', { user: viewer })
  ).json();
  expect(sharedList.sequences).toContainEqual(
    expect.objectContaining({ id: sequence.id, canEdit: false }),
  );
  expect(
    (
      await h.request(`/sequences/${sequence.id}`, {
        user: viewer,
        method: 'PATCH',
        body: { name: 'Foreign edit' },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await request(`/sequences/${sequence.id}`, {
        method: 'PATCH',
        headers: { origin: 'https://attacker.example' },
        body: { status: 'archived' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request('/sequences', {
        method: 'POST',
        body: { name: 'Blank', steps: [] },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request('/sequences', {
        method: 'POST',
        body: {
          name: 'Whitespace',
          steps: [{ subject: ' ', body: 'Body', delayHours: 0 }],
        },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request('/sequences', {
        method: 'POST',
        body: {
          name: 'Header injection',
          steps: [
            {
              subject: 'Hello\r\nBcc: stranger@example.invalid',
              body: 'Body',
              delayHours: 0,
            },
          ],
        },
      })
    ).status,
  ).toBe(400);
});

test('shared sequence detail never exposes recipient-specific snapshot content', async () => {
  const { sequence, enrollment } = await setup();
  const privateValue = `Salesforce-only-${fixtureId()}`;
  await h.sql(
    'UPDATE glyph_sequence_enrollments SET steps=$2::jsonb WHERE id=$1',
    [
      enrollment.id,
      JSON.stringify([
        {
          ...copy[0],
          subject: privateValue,
          body: privateValue,
          bodyHtml: `<p>${privateValue}</p>`,
        },
      ]),
    ],
  );
  const response = await h.request(`/sequences/${sequence.id}`, {
    user: h.identity(),
  });
  expect(response.status).toBe(200);
  const detail = await response.json();
  expect(JSON.stringify(detail)).not.toContain(privateValue);
  expect(detail.enrollments[0]).not.toHaveProperty('steps');
});

test('enrollment rejects cross-account contacts and previews, deduplicates and snapshots copy', async () => {
  const { sequence, enrollment, contactId } = await setup();
  const same = await request(`/sequences/${sequence.id}/enroll`, {
    method: 'POST',
    body: { contactIds: [contactId] },
  });
  expect(await same.json()).toEqual({ enrolled: 0, skipped: 1 });
  expect(
    (
      await request(`/sequences/${sequence.id}/enroll`, {
        method: 'POST',
        body: { contactIds: [fixtureId()] },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await request(`/sequences/${sequence.id}/enroll`, {
        method: 'POST',
        headers: {
          origin: 'https://fixture.replit.dev',
          'x-forwarded-host': 'fixture.replit.dev',
        },
        body: { contactIds: [contactId] },
      })
    ).status,
  ).toBe(409);
  await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: { steps: [{ ...copy[0], body: 'Changed later' }] },
  });
  expect((await stored(enrollment.id)).steps).toEqual(
    copy.map((step) => ({ ...step, subject: copy[0].subject })),
  );
  const result = await request(`/sequences/${sequence.id}`);
  const detail = await result.json();
  expect(detail.sequence.steps[0].body).toBe('Changed later');
  expect(detail.enrollments[0].contactEmail).toBe(enrollment.contact_email);
});

test('concurrent workers claim once, send once and wait for the next configured delay', async () => {
  const { enrollment, sequence } = await setup();
  const before = sendCount;
  await runBatch();
  expect(sendCount).toBe(before);
  await due(enrollment.id);
  await Promise.all([runBatch(), runBatch()]);
  expect(sendCount).toBe(before + 1);
  let row = await stored(enrollment.id);
  expect(row.status).toBe('active');
  expect(row.next_step).toBe(1);
  expect(new Date(row.next_at).getTime()).toBe(edge.now + 24 * 3_600_000);
  await runBatch();
  expect(sendCount).toBe(before + 1);
  edge.now += 24 * 3_600_000 + 1;
  await runBatch();
  expect(sendCount).toBe(before + 2);
  row = await stored(enrollment.id);
  expect(row.status).toBe('completed');
  const detail = await (await request(`/sequences/${sequence.id}`)).json();
  expect(detail.enrollments[0].attempts.map((a) => a.status)).toEqual([
    'sent',
    'sent',
  ]);
  expect(
    await h
      .sql('SELECT id FROM glyph_sequence_attempts WHERE enrollment_id=$1', [
        enrollment.id,
      ])
      .then((r) => r.rowCount),
  ).toBe(2);
});

test('three sequence steps use one verified Gmail thread and distinct tracking identities', async () => {
  const { enrollment } = await setup([
    ...copy,
    { ...copy[1], subject: 'A different legacy third subject' },
  ]);
  for (let index = 0; index < 3; index++) {
    edge.now += 24 * 3_600_000 + 1;
    await due(enrollment.id);
    await runBatch();
  }
  expect(sentRequests).toHaveLength(3);
  expect(sentRequests[0]).not.toHaveProperty('threadId');
  const rootGmail = [...sentMessages.values()][0];
  const rootReference = rootGmail.payload.headers[0].value;
  for (const request of sentRequests.slice(1)) {
    expect(request.threadId).toBe(rootGmail.threadId);
    const mime = Buffer.from(request.raw, 'base64url').toString();
    expect(mime).toContain(`In-Reply-To: ${rootReference}`);
    expect(mime).toContain(`References: ${rootReference}`);
    expect(mime).toContain(Buffer.from(copy[0].subject).toString('base64'));
    expect(mime).not.toContain(Buffer.from(copy[1].subject).toString('base64'));
  }
  const messages = (
    await h.sql(
      `SELECT m.id, m.pixel_token, m.rfc_message_id, t.conversation_id, t.reference_ids
     FROM glyph_sequence_attempts a JOIN glyph_messages m ON m.id=a.message_id
     LEFT JOIN glyph_message_threads t ON t.message_id=m.id
     WHERE a.enrollment_id=$1 ORDER BY a.step`,
      [enrollment.id],
    )
  ).rows;
  expect(new Set(messages.map((row) => row.pixel_token)).size).toBe(3);
  expect(new Set(messages.map((row) => row.rfc_message_id)).size).toBe(3);
  expect(messages[1].conversation_id).toBe(messages[0].id);
  expect(messages[2].conversation_id).toBe(messages[0].id);
  expect(messages[1].reference_ids).toEqual([rootReference.slice(1, -1)]);
});

test('recipients in the same sequence never share Gmail conversation identities', async () => {
  const { sequence, enrollment } = await setup();
  const contactId = fixtureId();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
     VALUES($1,$2,'Other','Recipient',$3,'example.invalid')`,
    [contactId, owner, `${contactId}@example.invalid`],
  );
  const enrolled = await request(`/sequences/${sequence.id}/enroll`, {
    method: 'POST',
    body: { contactIds: [contactId] },
  });
  expect(enrolled.status).toBe(200);
  const other = (
    await h.sql(
      'SELECT * FROM glyph_sequence_enrollments WHERE sequence_id=$1 AND id<>$2',
      [sequence.id, enrollment.id],
    )
  ).rows[0];
  const { dispatchSequenceEnrollment } =
    await import('../../artifacts/api-server/src/lib/sequence-dispatch.ts');
  for (const recipient of [enrollment, other]) {
    for (let step = 0; step < 2; step++) {
      edge.now += 24 * 3_600_000 + 1;
      await due(recipient.id);
      const claimed = await claim(owner, recipient.id, edge.now);
      expect(claimed).toBeTruthy();
      await dispatchSequenceEnrollment(claimed);
    }
  }
  expect(sentRequests).toHaveLength(4);
  const roots = [...sentMessages.values()].filter(
    (_message, index) => index % 2 === 0,
  );
  expect(sentRequests[1].threadId).toBe(roots[0].threadId);
  expect(sentRequests[3].threadId).toBe(roots[1].threadId);
  expect(sentRequests[1].threadId).not.toBe(sentRequests[3].threadId);
  const firstMime = Buffer.from(sentRequests[1].raw, 'base64url').toString();
  const otherMime = Buffer.from(sentRequests[3].raw, 'base64url').toString();
  expect(firstMime).toContain(`To: ${enrollment.contact_email}`);
  expect(otherMime).toContain(`To: ${other.contact_email}`);
  expect(otherMime).not.toContain(roots[0].payload.headers[0].value);
});

for (const failure of [
  'unavailable',
  'wrong-id',
  'missing-thread',
  'wrong-reference',
]) {
  test(`unverified original Gmail metadata holds follow-up without sending: ${failure}`, async () => {
    const { enrollment } = await setup();
    edge.now += 61_000;
    await due(enrollment.id);
    await runBatch();
    const before = sendCount;
    metadataMode = failure;
    edge.now += 24 * 3_600_000 + 1;
    await runBatch();
    expect(sendCount).toBe(before);
    expect((await stored(enrollment.id)).status).toBe('needs_attention');
    metadataMode = 'ok';
    edge.now += 61_000;
    await runBatch();
    expect(sendCount).toBe(before);
  });
}

test('pending legacy follow-ups keep the first actual sent subject without rewriting their body', async () => {
  const { enrollment } = await setup();
  edge.now += 61_000;
  await due(enrollment.id);
  await runBatch();
  const legacy = (await stored(enrollment.id)).steps;
  legacy[1] = {
    ...legacy[1],
    subject: 'Previously configured independent subject',
    body: 'Keep this previously authorized body',
  };
  await h.sql(
    'UPDATE glyph_sequence_enrollments SET steps=$2::jsonb WHERE id=$1',
    [enrollment.id, JSON.stringify(legacy)],
  );
  edge.now += 24 * 3_600_000 + 1;
  await runBatch();
  expect(sentRequests).toHaveLength(2);
  const mime = Buffer.from(sentRequests[1].raw, 'base64url').toString();
  expect(mime).toContain(Buffer.from(copy[0].subject).toString('base64'));
  expect(mime).not.toContain(Buffer.from(legacy[1].subject).toString('base64'));
  expect(mime).toContain(Buffer.from(legacy[1].body).toString('base64'));
  expect((await stored(enrollment.id)).steps).toEqual(legacy);
});

test('pre-send failures expose only a fixed phase and never retry a held step', async () => {
  const { enrollment } = await setup();
  await due(enrollment.id);
  await runBatch();
  const sentBeforeFailure = sendCount;

  replySearchMode = 'throw';
  edge.now += 24 * 3_600_000 + 1;
  await runBatch();

  const held = await stored(enrollment.id);
  expect(sendCount).toBe(sentBeforeFailure);
  expect(held.status).toBe('paused');
  expect(held.last_error).toContain('Gmail reply search');
  expect(held.last_error).toContain('No message was submitted');
  expect(held.last_error).not.toContain('PRIVATE_PROVIDER_DETAIL');
  replySearchMode = 'ok';
  await runBatch();
  expect(sendCount).toBe(sentBeforeFailure);
  expect((await stored(enrollment.id)).status).toBe('paused');
});

test('follow-ups cannot thread through an incomplete enrollment history', async () => {
  const { enrollment } = await setup();
  await h.sql('UPDATE glyph_sequence_enrollments SET next_step=1 WHERE id=$1', [
    enrollment.id,
  ]);
  edge.now += 61_000;
  await due(enrollment.id);
  const before = sendCount;
  await runBatch();
  expect(sendCount).toBe(before);
  expect((await stored(enrollment.id)).status).toBe('needs_attention');
  expect((await stored(enrollment.id)).last_error).toContain(
    'history is incomplete',
  );
});

test('each sequence step records its own pixel and link activity', async () => {
  const steps = copy.map((s) => ({
    ...s,
    body: `${s.body} https://example.invalid/demo`,
  }));
  const { enrollment } = await setup(steps);
  await due(enrollment.id);
  await runBatch();
  edge.now += 24 * 3_600_000 + 1;
  await runBatch();
  const { rows } = await h.sql(
    `SELECT m.id, m.pixel_token, m.track_opens, m.track_clicks, l.token
     FROM glyph_sequence_attempts a
     JOIN glyph_messages m ON m.id=a.message_id
     JOIN glyph_links l ON l.message_id=m.id
     WHERE a.enrollment_id=$1 ORDER BY a.step`,
    [enrollment.id],
  );
  expect(rows).toHaveLength(2);
  expect(new Set(rows.map((r) => r.pixel_token)).size).toBe(2);
  expect(new Set(rows.map((r) => r.token)).size).toBe(2);
  for (const r of rows) {
    expect(r.track_opens).toBe(true);
    expect(r.track_clicks).toBe(true);
    expect((await h.request(`/t/${r.pixel_token}.gif`)).status).toBe(200);
    expect(
      (await h.request(`/l/${r.token}`, { redirect: 'manual' })).status,
    ).toBe(302);
    const events = await h.sql(
      "SELECT type FROM glyph_events WHERE message_id=$1 AND type IN ('open','click') ORDER BY type",
      [r.id],
    );
    expect(events.rows.map((e) => e.type)).toEqual(['click', 'open']);
  }
});

test('rich sequence copy is sanitized, snapshotted, reloaded and sent with tracked labeled links', async () => {
  const bodyHtml =
    '<p><strong>Welcome</strong> <a href="https://example.invalid/offer">View offer</a><script>alert(1)</script><img src="https://example.invalid/private"></p>';
  const { sequence, enrollment } = await setup([
    {
      subject: 'Rich introduction',
      body: 'Welcome View offer',
      bodyHtml,
      delayHours: 0,
    },
  ]);
  expect(sequence.steps[0].bodyHtml).toContain('<strong>Welcome</strong>');
  expect(sequence.steps[0].bodyHtml).not.toMatch(/script|img|alert/);
  await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: {
      steps: [
        {
          subject: 'Edited',
          body: 'Changed',
          bodyHtml: '<p><em>Changed</em></p>',
          delayHours: 0,
        },
      ],
    },
  });
  const updated = await (await request(`/sequences/${sequence.id}`)).json();
  expect(updated.sequence.steps[0].bodyHtml).toContain('<em>Changed</em>');
  expect((await stored(enrollment.id)).steps[0].bodyHtml).toContain(
    '<strong>Welcome</strong>',
  );
  await due(enrollment.id);
  await runBatch();
  const encoded = sentMime.match(
    /Content-Type: text\/html[^]*?base64\r\n\r\n([^]*?)\r\n--/,
  )[1];
  const html = Buffer.from(encoded.replaceAll('\r\n', ''), 'base64').toString();
  expect(html).toContain('<strong>Welcome</strong>');
  expect(html).toContain('>View offer</a>');
  expect(html).toContain('/api/glyph/l/');
  expect(html).toContain('/api/glyph/t/');
  expect(html).not.toMatch(/<script|private|Changed/);
  const messages = await h.sql(
    'SELECT m.body_html FROM glyph_sequence_attempts a JOIN glyph_messages m ON m.id=a.message_id WHERE a.enrollment_id=$1',
    [enrollment.id],
  );
  expect(messages.rows[0].body_html).toContain('<strong>Welcome</strong>');
});

test('paused sequences do not starve active work; paused and cancelled enrollments do not send', async () => {
  const a = await setup();
  await due(a.enrollment.id);
  await request(`/sequences/${a.sequence.id}`, {
    method: 'PATCH',
    body: { status: 'paused' },
  });
  const b = await setup();
  await due(b.enrollment.id);
  await request(`/sequence-enrollments/${b.enrollment.id}`, {
    method: 'PATCH',
    body: { status: 'paused' },
  });
  const before = sendCount;
  await runBatch();
  expect(sendCount).toBe(before);
  await request(`/sequence-enrollments/${b.enrollment.id}`, {
    method: 'PATCH',
    body: { status: 'active' },
  });
  edge.now += 61_000;
  await runBatch();
  expect(sendCount).toBe(before + 1);
  await request(`/sequence-enrollments/${b.enrollment.id}`, {
    method: 'PATCH',
    body: { status: 'cancelled' },
  });
  await due(b.enrollment.id);
  await runBatch();
  expect(sendCount).toBe(before + 1);
});

test.each(['throw', 'reject'])(
  'a %s provider response is held, never automatically resent',
  async (mode) => {
    const { enrollment } = await setup();
    edge.now += 61_000;
    await due(enrollment.id);
    sendMode = mode;
    const before = sendCount;
    await runBatch();
    expect(sendCount).toBe(before + 1);
    expect((await stored(enrollment.id)).status).toBe('needs_attention');
    edge.now += 3_600_000;
    await runBatch();
    expect(sendCount).toBe(before + 1);
    expect(
      (
        await request(`/sequence-enrollments/${enrollment.id}`, {
          method: 'PATCH',
          body: { status: 'active' },
        })
      ).status,
    ).toBe(409);
  },
);

test('an interrupted claim survives a restart as needs-attention instead of a duplicate send', async () => {
  const { enrollment } = await setup();
  edge.now += 61_000;
  await due(enrollment.id);
  const results = await Promise.all([
    claim(owner, enrollment.id),
    claim(owner, enrollment.id),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const before = sendCount;
  edge.now += 901_000;
  await runBatch();
  expect((await stored(enrollment.id)).status).toBe('needs_attention');
  expect(sendCount).toBe(before);
});

test('a stored reply to any earlier sequence email stops subsequent steps', async () => {
  const { enrollment } = await setup();
  edge.now += 61_000;
  await due(enrollment.id);
  await runBatch();
  const attempt = (
    await h.sql(
      'SELECT message_id FROM glyph_sequence_attempts WHERE enrollment_id=$1',
      [enrollment.id],
    )
  ).rows[0];
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,'reply','fixture',$1)",
    [fixtureId(), attempt.message_id],
  );
  edge.now += 24 * 3_600_000 + 1;
  const before = sendCount;
  await runBatch();
  expect((await stored(enrollment.id)).status).toBe('replied');
  expect(sendCount).toBe(before);
});

test('incomplete recipient-specific reply scans postpone follow-ups rather than assume no reply', async () => {
  const { enrollment } = await setup();
  edge.now += 61_000;
  await due(enrollment.id);
  await runBatch();
  edge.now += 24 * 3_600_000 + 1;
  sendMode = 'partial';
  const before = sendCount;
  await runBatch();
  const row = await stored(enrollment.id);
  expect(row.status).toBe('active');
  expect(row.last_error).toContain('Reply check incomplete');
  expect(new Date(row.next_at).getTime()).toBe(edge.now + 300_000);
  expect(sendCount).toBe(before);
});

test('a fresh Gmail reply to an older step stops the remaining sequence and records activity', async () => {
  const { enrollment } = await setup([
    ...copy,
    { ...copy[1], subject: 'Final follow-up' },
  ]);
  edge.now += 61_000;
  await due(enrollment.id);
  await runBatch();
  edge.now += 24 * 3_600_000 + 1;
  await runBatch();
  const original = (
    await h.sql(
      `SELECT m.* FROM glyph_sequence_attempts a
    JOIN glyph_messages m ON m.id=a.message_id WHERE a.enrollment_id=$1 AND a.step=0`,
      [enrollment.id],
    )
  ).rows[0];
  edge.now += 45 * 86_400_000;
  reply = {
    id: `recipient-reply-${fixtureId()}`,
    threadId: `thread-${fixtureId()}`,
    internalDate: String(edge.now),
    labelIds: ['INBOX'],
    payload: {
      mimeType: 'text/plain',
      body: { data: Buffer.from('Yes, thank you').toString('base64url') },
      headers: [
        { name: 'Message-ID', value: `<reply-${fixtureId()}@example.invalid>` },
        { name: 'In-Reply-To', value: `<${original.rfc_message_id}>` },
        { name: 'From', value: enrollment.contact_email },
        { name: 'To', value: mailbox },
        { name: 'Subject', value: 'Re: Sequence introduction' },
        { name: 'Date', value: new Date(edge.now).toUTCString() },
      ],
    },
  };
  const before = sendCount;
  await runBatch();
  expect((await stored(enrollment.id)).status).toBe('replied');
  expect(sendCount).toBe(before);
  const events = await h.sql(
    "SELECT id FROM glyph_events WHERE message_id=$1 AND type='reply'",
    [original.id],
  );
  expect(events.rowCount).toBe(1);
  const search = edge.proxy.mock.calls.findLast(([, path]) =>
    path.includes('/messages?'),
  );
  expect(decodeURIComponent(search[1])).not.toContain('newer_than:30d');
});

test('pause and cancel remain usable without Gmail access, while account session remains required', async () => {
  const { enrollment, sequence } = await setup();
  edge.connections.mockResolvedValue([]);
  expect(
    (
      await request(`/sequence-enrollments/${enrollment.id}`, {
        method: 'PATCH',
        body: { status: 'paused' },
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await request(`/sequence-enrollments/${enrollment.id}`, {
        method: 'PATCH',
        body: { status: 'cancelled' },
      })
    ).status,
  ).toBe(200);
  expect((await request('/sequences', { session: null })).status).toBe(401);
  expect(
    (await request(`/sequences/${sequence.id}`, { method: 'PATCH', body: {} }))
      .status,
  ).toBe(400);
});

test('database foreign keys reject cross-owner enrollment and invalid attempts', async () => {
  const { enrollment } = await setup();
  await expect(
    h.sql('UPDATE glyph_sequence_enrollments SET owner_id=$1 WHERE id=$2', [
      'other-owner',
      enrollment.id,
    ]),
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    h.sql(
      "UPDATE glyph_sequence_enrollments SET status='unexpected' WHERE id=$1",
      [enrollment.id],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    h.sql(
      "UPDATE glyph_sequence_enrollments SET status='processing',claimed_at=NULL WHERE id=$1",
      [enrollment.id],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    h.sql('UPDATE glyph_sequence_enrollments SET next_step=99 WHERE id=$1', [
      enrollment.id,
    ]),
  ).rejects.toMatchObject({ code: '23514' });
});
