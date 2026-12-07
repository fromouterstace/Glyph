import { beforeAll, beforeEach, afterAll, expect, test } from 'vitest';
import { serviceHarness, edge } from './helpers/service-harness.mjs';
import { fixtureId, messageFixture } from '../lib/database-fixture.mjs';

let h, first, second, foreign;
const owner = 'group-owner';
const copy = [
  {
    subject: 'Private subject',
    body: 'PRIVATE_INDIVIDUAL_COPY',
    delayHours: 0,
    scheduledAt: '2027-01-03T15:31:00.000Z',
  },
];
const scheduled = [
  {
    subject: 'Private subject',
    body: 'PRIVATE_INDIVIDUAL_COPY',
    sendDate: '2027-01-03',
    sendTime: '07:31',
  },
];
async function individual(who, email) {
  const sequenceId = fixtureId(),
    enrollmentId = fixtureId(),
    batchId = fixtureId(),
    draftId = fixtureId();
  await h.sql(
    'INSERT INTO glyph_sequences(id,owner_id,name,steps,status) VALUES($1,$2,$3,$4,$5)',
    [
      sequenceId,
      who,
      'Individual lead sequence',
      JSON.stringify(copy),
      'active',
    ],
  );
  await h.sql(
    "INSERT INTO glyph_contacts(id,owner_id,email,email_suffix,first_name,last_name) VALUES($1,$2,$3,'example.invalid','Lead','Person')",
    [fixtureId(), who, email],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments(id,owner_id,sequence_id,contact_email,contact_name,mailbox_email,origin,steps,status,next_at)
    VALUES($1,$2,$3,$4,'Lead Person','sender@example.invalid','https://glyph.example',$5,'active','2027-01-03T15:31:00Z')`,
    [enrollmentId, who, sequenceId, email, JSON.stringify(copy)],
  );
  await h.sql(
    `INSERT INTO glyph_individual_batches(id,owner_id,external_id,organization_id,lead_ids,status)
    VALUES($1,$2,$1,'fixture-org','["fixture-lead"]','complete')`,
    [batchId, who],
  );
  await h.sql(
    `INSERT INTO glyph_individual_drafts(id,owner_id,batch_id,lead_id,email,first_name,last_name,company,time_zone,time_zone_source,steps,payload_hash,status,sequence_id,enrollment_id,approved_by,approved_at)
    VALUES($1,$2,$3,'fixture-lead',$4,'Lead','Person','Fixture Company','Etc/GMT+8','fallback',$5,'fixture-hash','approved',$6,$7,$2,now())`,
    [
      draftId,
      who,
      batchId,
      email,
      JSON.stringify(scheduled),
      sequenceId,
      enrollmentId,
    ],
  );
  return { sequenceId, enrollmentId, draftId, batchId };
}
async function namedCohort() {
  await h.sql(
    'UPDATE glyph_individual_batches SET batch_name=$1,lead_ids=$2 WHERE id=$3',
    [
      'Shopify pilot',
      JSON.stringify(['fixture-lead', 'second-lead']),
      first.batchId,
    ],
  );
  await h.sql(
    'UPDATE glyph_individual_drafts SET batch_id=$1,lead_id=$2 WHERE id=$3',
    [first.batchId, 'second-lead', second.draftId],
  );
  return first.batchId;
}
const request = (path = '', options = {}) =>
  h.request(`/sequence-groups${path}`, { user: owner, ...options });
const create = (ids = [first.sequenceId, second.sequenceId], name = 'Pilot') =>
  request('', { method: 'POST', body: { name, sequenceIds: ids } });
const snapshot = async () =>
  (
    await h.sql(`SELECT
  (SELECT jsonb_agg(s ORDER BY id) FROM glyph_sequences s) AS sequences,
  (SELECT jsonb_agg(e ORDER BY id) FROM glyph_sequence_enrollments e) AS enrollments,
  (SELECT jsonb_agg(d ORDER BY id) FROM glyph_individual_drafts d) AS drafts,
  (SELECT jsonb_agg(a ORDER BY id) FROM glyph_sequence_attempts a) AS attempts`)
  ).rows;
async function sentSignal(lead, type, automated = false, status = 'sent') {
  const message = await messageFixture(h.sql, { ownerId: owner, status });
  await h.sql(
    'INSERT INTO glyph_sequence_attempts(id,owner_id,enrollment_id,step,message_id) VALUES($1,$2,$3,0,$4)',
    [fixtureId(), owner, lead.enrollmentId, message.id],
  );
  await h.sql(
    'INSERT INTO glyph_events(id,message_id,type,source,automated,fingerprint) VALUES($1,$2,$3,$4,$5,$1)',
    [fixtureId(), message.id, type, 'fixture', automated],
  );
  return message;
}
beforeAll(async () => {
  h = await serviceHarness();
});
beforeEach(async () => {
  await h.sql(`TRUNCATE glyph_sequence_group_members,glyph_sequence_groups,glyph_individual_notifications,
    glyph_individual_drafts,glyph_individual_batches,glyph_sequence_attempts,glyph_sequence_enrollments,
    glyph_sequences,glyph_contacts,glyph_events,glyph_messages CASCADE`);
  edge.now = Date.UTC(2027, 0, 2, 8);
  edge.proxy.mockReset().mockImplementation(() => {
    throw new Error('Grouping must not call external providers');
  });
  first = await individual(owner, 'first@example.invalid');
  second = await individual(owner, 'second@example.invalid');
  foreign = await individual('other-owner', 'other@example.invalid');
});
afterAll(async () => {
  await h?.close();
});

test('existing named cohorts appear automatically without writing or changing sending records', async () => {
  const id = await namedCohort();
  const before = await snapshot();
  const response = await request();
  expect(response.status).toBe(200);
  const { groups } = await response.json();
  expect(groups).toHaveLength(1);
  expect(groups[0]).toMatchObject({
    id,
    name: 'Shopify pilot',
    reportType: 'cohort',
    sequenceIds: [first.sequenceId, second.sequenceId].sort(),
  });
  expect((await (await request()).json()).groups).toEqual(groups);
  expect(await snapshot()).toEqual(before);
  const stored = await h.sql(
    'SELECT (SELECT count(*) FROM glyph_sequence_groups)::int AS groups, (SELECT count(*) FROM glyph_sequence_group_members)::int AS members',
  );
  expect(stored.rows).toEqual([{ groups: 0, members: 0 }]);
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('cohort details aggregate actual signals and preserve independent sending history', async () => {
  const id = await namedCohort();
  await sentSignal(first, 'click');
  await sentSignal(second, 'open');
  const before = await snapshot();
  const response = await request(`/${id}`);
  expect(response.status).toBe(200);
  const detail = await response.json();
  expect(detail.group).toMatchObject({
    id,
    name: 'Shopify pilot',
    reportType: 'cohort',
  });
  expect(detail.total).toMatchObject({
    assigned: 2,
    sent: 2,
    messagesWithClicks: 1,
    pixelLoads: 1,
    messagesWithPixelLoads: 1,
  });
  expect(detail.statusCounts).toEqual({ active: 2 });
  expect(detail.leads).toHaveLength(2);
  expect(detail.steps).toEqual([{ step: 1, metrics: detail.total }]);
  expect(JSON.stringify(detail)).not.toContain('PRIVATE_INDIVIDUAL_COPY');
  expect(await snapshot()).toEqual(before);
});

test('cohort reports remain owner-private and reject group edits', async () => {
  const id = await namedCohort();
  const before = await snapshot();
  expect((await request(`/${id}`, { user: 'other-owner' })).status).toBe(404);
  expect((await request(`/${id}`, { user: null })).status).toBe(401);
  expect(
    (await (await request('', { user: 'other-owner' })).json()).groups,
  ).toEqual([]);
  expect(
    (
      await request(`/${id}`, {
        method: 'PATCH',
        body: { revision: 1, name: 'Overwrite cohort' },
      })
    ).status,
  ).toBe(404);
  expect(await snapshot()).toEqual(before);
});

test('starting an owned cohort resumes paused work but never clears send uncertainty', async () => {
  const id = await namedCohort();
  await h.sql(
    "UPDATE glyph_sequences SET status='paused' WHERE id=ANY($1::text[])",
    [[first.sequenceId, second.sequenceId]],
  );
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='paused' WHERE id=$1",
    [first.enrollmentId],
  );
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='needs_attention' WHERE id=$1",
    [second.enrollmentId],
  );

  const response = await request(`/${id}/control`, {
    method: 'POST',
    body: { action: 'start' },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    action: 'start',
    updatedSequences: 1,
    updatedEnrollments: 1,
    skippedArchivedSequences: 0,
    skippedNeedsAttention: 1,
    leftProcessing: 0,
  });
  const state = await h.sql(
    `SELECT s.status AS sequence_status,e.status AS enrollment_status
     FROM glyph_sequences s JOIN glyph_sequence_enrollments e
       ON e.owner_id=s.owner_id AND e.sequence_id=s.id
     WHERE s.id=ANY($1::text[]) ORDER BY array_position($1::text[],s.id)`,
    [[first.sequenceId, second.sequenceId]],
  );
  expect(
    state.rows.map((row) => [row.sequence_status, row.enrollment_status]),
  ).toEqual([
    ['active', 'active'],
    ['paused', 'needs_attention'],
  ]);
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('stopping an owned cohort pauses active work and leaves processing untouched', async () => {
  const id = await namedCohort();
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='processing',claimed_at=now() WHERE id=$1",
    [second.enrollmentId],
  );

  const response = await request(`/${id}/control`, {
    method: 'POST',
    body: { action: 'stop' },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    action: 'stop',
    updatedSequences: 2,
    updatedEnrollments: 1,
    skippedArchivedSequences: 0,
    skippedNeedsAttention: 0,
    leftProcessing: 1,
  });
  const state = await h.sql(
    `SELECT s.status AS sequence_status,e.status AS enrollment_status
     FROM glyph_sequences s JOIN glyph_sequence_enrollments e
       ON e.owner_id=s.owner_id AND e.sequence_id=s.id
     WHERE s.id=ANY($1::text[]) ORDER BY array_position($1::text[],s.id)`,
    [[first.sequenceId, second.sequenceId]],
  );
  expect(
    state.rows.map((row) => [row.sequence_status, row.enrollment_status]),
  ).toEqual([
    ['paused', 'paused'],
    ['paused', 'processing'],
  ]);
  const other = await h.sql(
    'SELECT status FROM glyph_sequence_enrollments WHERE id=$1',
    [foreign.enrollmentId],
  );
  expect(other.rows[0].status).toBe('active');
});

test('starting an owned reporting group resumes paused members, not uncertainty', async () => {
  const group = await (await create()).json();
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='paused' WHERE id=$1",
    [first.enrollmentId],
  );
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='needs_attention' WHERE id=$1",
    [second.enrollmentId],
  );
  const membersBefore = await h.sql(
    'SELECT sequence_id,removed_at FROM glyph_sequence_group_members WHERE group_id=$1 ORDER BY sequence_id',
    [group.id],
  );

  const response = await request(`/${group.id}/control`, {
    method: 'POST',
    body: { action: 'start', revision: group.revision },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    action: 'start',
    updatedSequences: 0,
    updatedEnrollments: 1,
    skippedArchivedSequences: 0,
    skippedNeedsAttention: 1,
    leftProcessing: 0,
  });
  const state = await h.sql(
    `SELECT s.status AS sequence_status,e.status AS enrollment_status
     FROM glyph_sequences s JOIN glyph_sequence_enrollments e
       ON e.owner_id=s.owner_id AND e.sequence_id=s.id
     WHERE s.id=ANY($1::text[]) ORDER BY array_position($1::text[],s.id)`,
    [[first.sequenceId, second.sequenceId]],
  );
  expect(
    state.rows.map((row) => [row.sequence_status, row.enrollment_status]),
  ).toEqual([
    ['active', 'active'],
    ['active', 'needs_attention'],
  ]);
  expect(
    (
      await h.sql(
        'SELECT sequence_id,removed_at FROM glyph_sequence_group_members WHERE group_id=$1 ORDER BY sequence_id',
        [group.id],
      )
    ).rows,
  ).toEqual(membersBefore.rows);
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('stopping an owned reporting group pauses active members but not in-flight sends', async () => {
  const group = await (await create()).json();
  await h.sql(
    "UPDATE glyph_sequence_enrollments SET status='processing',claimed_at=now() WHERE id=$1",
    [second.enrollmentId],
  );

  const response = await request(`/${group.id}/control`, {
    method: 'POST',
    body: { action: 'stop', revision: group.revision },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    action: 'stop',
    updatedSequences: 2,
    updatedEnrollments: 1,
    skippedArchivedSequences: 0,
    skippedNeedsAttention: 0,
    leftProcessing: 1,
  });
  const state = await h.sql(
    `SELECT s.status AS sequence_status,e.status AS enrollment_status
     FROM glyph_sequences s JOIN glyph_sequence_enrollments e
       ON e.owner_id=s.owner_id AND e.sequence_id=s.id
     WHERE s.id=ANY($1::text[]) ORDER BY array_position($1::text[],s.id)`,
    [[first.sequenceId, second.sequenceId]],
  );
  expect(
    state.rows.map((row) => [row.sequence_status, row.enrollment_status]),
  ).toEqual([
    ['paused', 'paused'],
    ['paused', 'processing'],
  ]);
  const other = await h.sql(
    'SELECT status FROM glyph_sequence_enrollments WHERE id=$1',
    [foreign.enrollmentId],
  );
  expect(other.rows[0].status).toBe('active');
});

test('stale reporting-group control cannot act on changed membership', async () => {
  const group = await (await create()).json();
  expect(
    (
      await request(`/${group.id}/control`, {
        method: 'POST',
        body: { action: 'start' },
      })
    ).status,
  ).toBe(409);
  await request(`/${group.id}`, {
    method: 'PATCH',
    body: { revision: group.revision, name: 'Changed pilot' },
  });
  const before = await snapshot();
  const response = await request(`/${group.id}/control`, {
    method: 'POST',
    body: { action: 'start', revision: group.revision },
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error).toContain('group changed');
  expect(await snapshot()).toEqual(before);
});

test('bulk controls reject foreign groups/cohorts and invalid actions', async () => {
  const cohortId = await namedCohort();
  const personalGroup = await (await create()).json();
  expect(
    (
      await request(`/${personalGroup.id}/control`, {
        user: 'other-owner',
        method: 'POST',
        body: { action: 'start', revision: personalGroup.revision },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await request(`/${personalGroup.id}/control`, {
        user: null,
        method: 'POST',
        body: { action: 'start', revision: personalGroup.revision },
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await request(`/${cohortId}/control`, {
        user: 'other-owner',
        method: 'POST',
        body: { action: 'start' },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await request(`/${cohortId}/control`, {
        method: 'POST',
        body: { action: 'send' },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request(`/${cohortId}/control`, {
        user: null,
        method: 'POST',
        body: { action: 'stop' },
      })
    ).status,
  ).toBe(401);
});

test('cohort membership follows approvals, retains archived history and coexists with manual groups', async () => {
  const id = await namedCohort();
  await h.sql(
    "UPDATE glyph_individual_drafts SET status='pending_review',sequence_id=NULL,enrollment_id=NULL,approved_by=NULL,approved_at=NULL WHERE id=$1",
    [second.draftId],
  );
  let detail = await (await request(`/${id}`)).json();
  expect(detail.group.sequenceIds).toEqual([first.sequenceId]);
  await h.sql(
    "UPDATE glyph_individual_drafts SET status='approved',sequence_id=$1,enrollment_id=$2,approved_by=$3,approved_at=now() WHERE id=$4",
    [second.sequenceId, second.enrollmentId, owner, second.draftId],
  );
  await h.sql(
    'UPDATE glyph_individual_drafts SET archived_at=now() WHERE id=$1',
    [first.draftId],
  );
  detail = await (await request(`/${id}`)).json();
  expect(detail.group.sequenceIds).toEqual(
    [first.sequenceId, second.sequenceId].sort(),
  );
  expect(detail.total.assigned).toBe(2);
  await h.sql(
    'UPDATE glyph_individual_drafts SET archived_at=NULL WHERE id=$1',
    [first.draftId],
  );
  const saved = await (await create()).json();
  const listed = (await (await request()).json()).groups;
  expect(listed.map((g) => g.id).sort()).toEqual([id, saved.id].sort());
  expect((await (await request(`/${id}`)).json()).total.assigned).toBe(2);
});

test('creating and reloading a group persists selected membership without changing sending state', async () => {
  const before = await snapshot();
  const response = await create(undefined, '  Crowdfunding  ');
  expect(response.status).toBe(201);
  const saved = await response.json();
  const loaded = (await (await request()).json()).groups;
  expect(loaded).toEqual([saved]);
  expect(saved).toMatchObject({
    name: 'Crowdfunding',
    revision: 1,
    sequenceIds: [first.sequenceId, second.sequenceId],
  });
  expect(await snapshot()).toEqual(before);
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('candidate choices identify owned approved individual sequences but not other owners', async () => {
  const candidates = (await (await request('/candidates')).json()).sequences;
  expect(candidates.map((row) => row.id).sort()).toEqual(
    [first.sequenceId, second.sequenceId].sort(),
  );
  expect(candidates[0]).toMatchObject({
    company: 'Fixture Company',
    contactName: 'Lead Person',
    stepCount: 1,
    groupId: null,
  });
  expect(JSON.stringify(candidates)).not.toContain('PRIVATE_INDIVIDUAL_COPY');
});
test('group reporting counts stored sent-message signals independently without fabricating opens', async () => {
  const { id } = await (await create()).json();
  const clicked = await sentSignal(first, 'click');
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,'reply','fixture',$1)",
    [fixtureId(), clicked.id],
  );
  const pixel = await sentSignal(second, 'open');
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,automated,fingerprint) VALUES($1,$2,'click','fixture',true,$1),($3,$2,'open','fixture',false,$3)",
    [fixtureId(), pixel.id, fixtureId()],
  );
  const detail = await (await request(`/${id}`)).json();
  expect(detail.total).toEqual({
    assigned: 2,
    sent: 2,
    replies: 1,
    messagesWithClicks: 1,
    pixelLoads: 2,
    messagesWithPixelLoads: 1,
  });
  expect(
    detail.leads.find((row) => row.id === first.enrollmentId).total.pixelLoads,
  ).toBe(0);
  expect(detail.steps).toEqual([{ step: 1, metrics: detail.total }]);
  expect(detail.statusCounts).toEqual({ active: 2 });
  expect(JSON.stringify(detail)).not.toMatch(
    /PRIVATE_INDIVIDUAL_COPY|Private subject|sender@example.invalid/,
  );
});
test('group reporting excludes unsent message events and unrelated history', async () => {
  const { id } = await (await create()).json();
  await sentSignal(first, 'open', false, 'uncertain');
  await messageFixture(h.sql, { ownerId: owner });
  const detail = await (await request(`/${id}`)).json();
  expect(detail.total).toMatchObject({
    assigned: 2,
    sent: 0,
    pixelLoads: 0,
    messagesWithClicks: 0,
  });
});
test.each([
  ['duplicate', () => [first.sequenceId, first.sequenceId], 400],
  ['foreign', () => [first.sequenceId, foreign.sequenceId], 409],
  [
    'missing',
    () => [first.sequenceId, '00000000-0000-4000-8000-999999999999'],
    409,
  ],
  ['too few', () => [first.sequenceId], 400],
])(
  'invalid %s membership is rejected atomically',
  async (_name, ids, status) => {
    expect((await create(ids())).status).toBe(status);
    expect((await (await request()).json()).groups).toEqual([]);
    expect(
      (await h.sql('SELECT * FROM glyph_sequence_group_members')).rows,
    ).toEqual([]);
  },
);
test('generic sequences cannot masquerade as individual sequence candidates', async () => {
  await h.sql(
    'UPDATE glyph_individual_drafts SET sequence_id=NULL,status=$1 WHERE id=$2',
    ['pending_review', second.draftId],
  );
  expect((await create()).status).toBe(409);
  expect((await (await request()).json()).groups).toEqual([]);
});
test('overlapping concurrent group creations result in only one saved group', async () => {
  const responses = await Promise.all([create(), create()]);
  expect(responses.map((row) => row.status).sort()).toEqual([201, 409]);
  expect((await (await request()).json()).groups).toHaveLength(1);
});
test('membership edits retain removed associations and do not alter per-lead sending', async () => {
  const third = await individual(owner, 'third@example.invalid');
  const group = await (await create()).json();
  const before = await snapshot();
  const response = await request(`/${group.id}`, {
    method: 'PATCH',
    body: {
      revision: 1,
      name: 'Renamed',
      sequenceIds: [second.sequenceId, third.sequenceId],
    },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    name: 'Renamed',
    revision: 2,
    sequenceIds: [second.sequenceId, third.sequenceId],
  });
  const removed = (
    await h.sql(
      'SELECT removed_at FROM glyph_sequence_group_members WHERE group_id=$1 AND sequence_id=$2',
      [group.id, first.sequenceId],
    )
  ).rows[0];
  expect(removed.removed_at).not.toBeNull();
  expect(await snapshot()).toEqual(before);
  const free = (await (await request('/candidates')).json()).sequences.find(
    (row) => row.id === first.sequenceId,
  );
  expect(free.groupId).toBeNull();
});
test('a stale edit cannot overwrite a newer group name or membership', async () => {
  const group = await (await create()).json();
  await request(`/${group.id}`, {
    method: 'PATCH',
    body: { revision: 1, name: 'New name' },
  });
  const response = await request(`/${group.id}`, {
    method: 'PATCH',
    body: { revision: 1, name: 'Stale name' },
  });
  expect(response.status).toBe(409);
  expect((await (await request(`/${group.id}`)).json()).group.name).toBe(
    'New name',
  );
});
test('an occupied replacement rolls back its group revision and name', async () => {
  const third = await individual(owner, 'third@example.invalid');
  const fourth = await individual(owner, 'fourth@example.invalid');
  const group = await (await create()).json();
  await create([third.sequenceId, fourth.sequenceId], 'Other');
  const response = await request(`/${group.id}`, {
    method: 'PATCH',
    body: {
      revision: 1,
      name: 'Not saved',
      sequenceIds: [first.sequenceId, third.sequenceId],
    },
  });
  expect(response.status).toBe(409);
  expect((await (await request(`/${group.id}`)).json()).group).toEqual(group);
});
test('another signed-in viewer cannot read or mutate a personal group', async () => {
  const group = await (await create()).json();
  expect((await request(`/${group.id}`, { user: 'other-owner' })).status).toBe(
    404,
  );
  expect(
    (
      await request(`/${group.id}`, {
        user: 'other-owner',
        method: 'PATCH',
        body: { revision: 1, name: 'Hijack' },
      })
    ).status,
  ).toBe(404);
  expect(
    (await (await request('', { user: 'other-owner' })).json()).groups,
  ).toEqual([]);
});
test.each(['', '/candidates', '/00000000-0000-4000-8000-000000000000'])(
  'group reads %s require a session despite forged owner headers',
  async (path) => {
    expect(
      (await request(path, { user: null, headers: { 'x-owner-id': owner } }))
        .status,
    ).toBe(401);
  },
);
test('group writes require the same trusted browser origin', async () => {
  const response = await request('', {
    method: 'POST',
    headers: { origin: 'https://evil.example' },
    body: {
      name: 'Forged',
      sequenceIds: [first.sequenceId, second.sequenceId],
    },
  });
  expect(response.status).toBe(403);
  expect((await (await request()).json()).groups).toEqual([]);
});
test.each(['POST', 'PATCH'])(
  'group %s rejects a missing session before validating input',
  async (method) => {
    const path =
      method === 'PATCH' ? '/00000000-0000-4000-8000-000000000000' : '';
    const response = await request(path, { user: null, method, body: {} });
    expect(response.status).toBe(401);
  },
);
test('group creation cannot accept a client-supplied owner', async () => {
  const response = await request('', {
    method: 'POST',
    body: {
      ownerId: 'other-owner',
      name: 'Forged owner',
      sequenceIds: [first.sequenceId, second.sequenceId],
    },
  });
  expect(response.status).toBe(400);
  expect((await (await request()).json()).groups).toEqual([]);
});
test('database relationships reject cross-owner memberships even outside the service', async () => {
  const group = await (await create()).json();
  await expect(
    h.sql(
      'INSERT INTO glyph_sequence_group_members(owner_id,group_id,sequence_id) VALUES($1,$2,$3)',
      [owner, group.id, foreign.sequenceId],
    ),
  ).rejects.toMatchObject({ code: '23503' });
});
