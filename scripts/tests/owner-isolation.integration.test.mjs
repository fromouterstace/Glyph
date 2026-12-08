import { beforeAll, afterAll, expect, test } from 'vitest';
import {
  serviceHarness,
  edge,
  defaultProvider,
  mailbox,
} from './helpers/service-harness.mjs';
import { messageFixture, fixtureId } from '../lib/database-fixture.mjs';

let h;
beforeAll(async () => {
  h = await serviceHarness();
});
afterAll(async () => {
  await h?.close();
});

async function twoOwners() {
  edge.proxy.mockImplementation(defaultProvider);
  const owner = h.identity(),
    other = h.identity();
  const own = await messageFixture(h.sql, { ownerId: owner });
  const foreign = await messageFixture(h.sql, { ownerId: other });
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES ($1,$2,'open','fixture',$3)",
    [fixtureId(), foreign.id, fixtureId()],
  );
  await h.sql(
    'INSERT INTO glyph_links(id,message_id,token,url) VALUES ($1,$2,$3,$4)',
    [
      fixtureId(),
      foreign.id,
      fixtureId().replaceAll('-', '').padStart(48, '0'),
      'https://example.invalid/private',
    ],
  );
  return { owner, other, own, foreign };
}

async function addEvent(sql, message, type, occurredAt) {
  await sql(
    'INSERT INTO glyph_events(id,message_id,type,source,fingerprint,occurred_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [fixtureId(), message.id, type, 'fixture', fixtureId(), occurredAt],
  );
}

test('actual message summaries exclude scanners and other messages rather than relying on an unused presenter', async () => {
  const f = await twoOwners();
  const sibling = await messageFixture(h.sql, { ownerId: f.owner });
  await addEvent(h.sql, f.own, 'open', '2026-01-01T00:00:00Z');
  await addEvent(h.sql, f.own, 'click', '2026-01-02T00:00:00Z');
  await addEvent(h.sql, sibling, 'reply', '2026-01-03T00:00:00Z');
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,source,fingerprint,automated,occurred_at)
     VALUES ($1,$2,'reply','fixture',$3,true,'2026-01-04T00:00:00Z')`,
    [fixtureId(), f.own.id, fixtureId()],
  );
  const response = await h.request(`/messages/${f.own.id}`, { user: f.owner });
  expect(response.status).toBe(200);
  const { message } = await response.json();
  expect([message.opens, message.clicks, message.replies]).toEqual([1, 1, 0]);
  expect(message.lastActivityAt).toBe('2026-01-04T00:00:00.000Z');
  expect(
    (await h.request(`/messages/${f.own.id}`, { user: f.other })).status,
  ).toBe(404);
});

test('anonymous account reads require authentication before returning user data', async () => {
  const f = await twoOwners();
  for (const path of [
    '/overview',
    '/messages',
    `/messages/${f.own.id}`,
    `/messages/${f.own.id}/events/0`,
    '/activity',
    '/settings',
    '/connection',
  ]) {
    const response = await h.request(path);
    expect(response.status, `${path} must require sign-in`).toBe(401);
  }
});

test('a signed-in owner lists only their own messages', async () => {
  const f = await twoOwners();
  const response = await h.request('/messages', { user: f.owner });
  const body = await response.text();
  expect(response.status, body).toBe(200);
  const page = JSON.parse(body);
  expect(page.items.map((row) => row.id)).toEqual([f.own.id]);
  expect(page.pagination).toEqual({
    limit: 50,
    offset: 0,
    total: 1,
    hasMore: false,
  });
});

test('message pagination is bounded, stable, filtered, and owner-scoped', async () => {
  const owner = h.identity();
  const other = h.identity();
  const own = [];
  for (let index = 0; index < 5; index++) {
    const message = await messageFixture(h.sql, { ownerId: owner });
    await h.sql('UPDATE glyph_messages SET created_at=$2 WHERE id=$1', [
      message.id,
      new Date(Date.UTC(2026, 0, 1, index)),
    ]);
    own.push(message);
  }
  const foreign = await messageFixture(h.sql, { ownerId: other });
  await h.sql('UPDATE glyph_messages SET created_at=$2 WHERE id=$1', [
    foreign.id,
    new Date(Date.UTC(2026, 0, 2)),
  ]);
  const response = await h.request('/messages?limit=2&offset=1', {
    user: owner,
  });
  const body = await response.text();
  expect(response.status, body).toBe(200);
  const page = JSON.parse(body);
  expect(page.items.map((row) => row.id)).toEqual([own[3].id, own[2].id]);
  expect(page.pagination).toEqual({
    limit: 2,
    offset: 1,
    total: 5,
    hasMore: true,
  });
  const invalid = await h.request('/messages?limit=101', { user: owner });
  expect(invalid.status).toBe(400);
  const excessiveOffset = await h.request('/messages?offset=10001', {
    user: owner,
  });
  expect(excessiveOffset.status).toBe(400);
});

test('message search and signal filters run before pagination', async () => {
  const owner = h.identity();
  const opened = await messageFixture(h.sql, { ownerId: owner });
  const unopened = await messageFixture(h.sql, { ownerId: owner });
  await h.sql(
    "UPDATE glyph_messages SET subject='Quarterly proposal' WHERE id=$1",
    [opened.id],
  );
  await h.sql(
    "UPDATE glyph_messages SET subject='Quarterly follow-up' WHERE id=$1",
    [unopened.id],
  );
  await addEvent(h.sql, opened, 'open', new Date(Date.UTC(2026, 0, 1)));
  const response = await h.request(
    '/messages?search=Quarterly&status=opened&limit=1',
    { user: owner },
  );
  const body = await response.text();
  expect(response.status, body).toBe(200);
  const page = JSON.parse(body);
  expect(page.items.map((message) => message.id)).toEqual([opened.id]);
  expect(page.pagination.total).toBe(1);
  expect(page.pagination.hasMore).toBe(false);
});

test('a foreign message detail cannot expose its body, links or events', async () => {
  const f = await twoOwners();
  const response = await h.request(`/messages/${f.foreign.id}`, {
    user: f.owner,
  });
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Email not found' });
  const eventResponse = await h.request(`/messages/${f.foreign.id}/events/0`, {
    user: f.owner,
  });
  expect(eventResponse.status).toBe(404);
});

test('the rightful owner can retrieve their message with its links and events', async () => {
  const f = await twoOwners();
  const response = await h.request(`/messages/${f.foreign.id}`, {
    user: f.other,
  });
  const body = await response.text();
  expect(response.status, body).toBe(200);
  const detail = JSON.parse(body);
  expect(detail.message.id).toBe(f.foreign.id);
  expect(detail.links).toHaveLength(1);
  expect(detail.message.opens).toBe(1);
});

test('message signal history is returned in bounded owner-scoped pages', async () => {
  const f = await twoOwners();
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,source,fingerprint,occurred_at)
     SELECT 'history-event-' || n::text,$1,'open','fixture',
       'history-fingerprint-' || n::text,
       TIMESTAMPTZ '2026-01-01 00:00:00+00' + n * INTERVAL '1 second'
     FROM generate_series(1,120) AS n`,
    [f.foreign.id],
  );
  const page = await (
    await h.request(`/messages/${f.foreign.id}/events/50`, {
      user: f.other,
    })
  ).json();
  expect(page.items).toHaveLength(50);
  expect(page.items.every((event) => event.messageId === f.foreign.id)).toBe(
    true,
  );
  expect(page.pagination).toEqual({
    limit: 50,
    offset: 50,
    total: 121,
    hasMore: true,
  });
  const excessiveOffset = await h.request(
    `/messages/${f.foreign.id}/events/10001`,
    { user: f.other },
  );
  expect(excessiveOffset.status).toBe(400);
});

test('overview counts only the authenticated owner’s engagement', async () => {
  const f = await twoOwners();
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,source,fingerprint,occurred_at)
     SELECT 'event-' || n::text,$1,'open','fixture','fingerprint-' || n::text,
       TIMESTAMPTZ '2026-01-01 00:00:00+00' + n * INTERVAL '1 second'
     FROM generate_series(1,125) AS n`,
    [f.own.id],
  );
  const overview = await (
    await h.request('/overview', { user: f.owner })
  ).json();
  expect(overview.totalSent).toBe(1);
  expect(overview.totalOpens).toBe(125);
  expect(overview.openRate).toBe(100);
  const response = await h.request('/messages?limit=1', { user: f.owner });
  const body = await response.text();
  expect(response.status, body).toBe(200);
  const messages = JSON.parse(body);
  expect(messages.items[0].opens).toBe(125);
});

test('overview reports owner-scoped outreach operations without conflating states', async () => {
  const f = await twoOwners();
  const activeSequenceId = fixtureId();
  const pausedSequenceId = fixtureId();
  const activeEmail = 'active@example.invalid';
  const pausedEmail = 'paused@example.invalid';
  const attentionEmail = 'attention@example.invalid';
  const processingEmail = 'processing@example.invalid';
  const steps = JSON.stringify([
    { subject: 'Fixture', body: 'Fixture', delayHours: 0 },
  ]);
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
     VALUES ($1,$6,'Active','Recipient',$2,'example.invalid'),
       ($3,$6,'Paused','Recipient',$4,'example.invalid'),
       ($5,$6,'Attention','Recipient',$7,'example.invalid'),
       ($8,$6,'Processing','Recipient',$9,'example.invalid')`,
    [
      fixtureId(),
      activeEmail,
      fixtureId(),
      pausedEmail,
      fixtureId(),
      f.owner,
      attentionEmail,
      fixtureId(),
      processingEmail,
    ],
  );
  await h.sql(
    `INSERT INTO glyph_sequences(id,owner_id,name,steps,status)
     VALUES ($1,$3,'Active fixture',$4,'active'),
       ($2,$3,'Paused fixture',$4,'paused')`,
    [activeSequenceId, pausedSequenceId, f.owner, steps],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments
      (id,owner_id,sequence_id,contact_email,contact_name,mailbox_email,origin,steps,status,next_at,claimed_at)
     VALUES ($1,$2,$3,$4,'Active Recipient','sender@example.invalid','https://glyph.example',$8,'active',TIMESTAMPTZ '2020-01-01T00:00:00Z',NULL),
       ($5,$2,$6,$7,'Paused Recipient','sender@example.invalid','https://glyph.example',$8,'active',now(),NULL),
       ($9,$2,$3,$10,'Attention Recipient','sender@example.invalid','https://glyph.example',$8,'needs_attention',now(),NULL),
       ($11,$2,$3,$12,'Processing Recipient','sender@example.invalid','https://glyph.example',$8,'processing',now(),now())`,
    [
      fixtureId(),
      f.owner,
      activeSequenceId,
      activeEmail,
      fixtureId(),
      pausedSequenceId,
      pausedEmail,
      steps,
      fixtureId(),
      attentionEmail,
      fixtureId(),
      processingEmail,
    ],
  );
  await messageFixture(h.sql, { ownerId: f.owner, status: 'draft' });
  await messageFixture(h.sql, { ownerId: f.owner, status: 'sending' });
  await messageFixture(h.sql, { ownerId: f.owner, status: 'uncertain' });
  await messageFixture(h.sql, { ownerId: f.owner, status: 'failed' });

  const ownerOverview = await (
    await h.request('/overview', { user: f.owner })
  ).json();
  expect(ownerOverview.outreach).toEqual({
    activeSequences: 1,
    activeEnrollments: 1,
    dueEnrollments: 1,
    processingEnrollments: 1,
    pausedEnrollments: 1,
    needsAttentionEnrollments: 1,
    draftEmails: 1,
    sendingEmails: 1,
    uncertainEmails: 1,
    failedEmails: 1,
  });
  const otherOverview = await (
    await h.request('/overview', { user: f.other })
  ).json();
  expect(otherOverview.outreach).toEqual({
    activeSequences: 0,
    activeEnrollments: 0,
    dueEnrollments: 0,
    processingEnrollments: 0,
    pausedEnrollments: 0,
    needsAttentionEnrollments: 0,
    draftEmails: 0,
    sendingEmails: 0,
    uncertainEmails: 0,
    failedEmails: 0,
  });
});

test('owner and event time indexes support bounded history reads', async () => {
  const indexes = (
    await h.sql(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = current_schema()
         AND tablename IN ('glyph_messages', 'glyph_events')`,
    )
  ).rows.map((row) => row.indexname);
  expect(indexes).toEqual(
    expect.arrayContaining([
      'glyph_messages_owner_idx',
      'glyph_events_message_idx',
      'glyph_events_time_idx',
    ]),
  );
});

for (const method of ['PATCH', 'DELETE', 'POST']) {
  test(`${method} cannot change or send another owner's message`, async () => {
    const f = await twoOwners();
    const path = `/messages/${f.foreign.id}${method === 'POST' ? '/send' : ''}`;
    const response = await h.request(path, {
      user: f.owner,
      method,
      body:
        method === 'PATCH'
          ? {
              recipientEmail: 'intruder@example.invalid',
              recipientName: 'Intrusion',
              subject: 'Intrusion',
              body: 'Intrusion',
              trackOpens: true,
              trackClicks: true,
            }
          : undefined,
    });
    expect(response.status).toBe(method === 'DELETE' ? 409 : 404);
    const row = (
      await h.sql('SELECT subject,status FROM glyph_messages WHERE id=$1', [
        f.foreign.id,
      ])
    ).rows[0];
    expect(row).toEqual({ subject: 'Fixture subject', status: 'sent' });
    expect(
      edge.proxy.mock.calls.some(([, path]) => path.endsWith('/messages/send')),
    ).toBe(false);
  });
}

test('activity does not expose another owner’s signals', async () => {
  const f = await twoOwners();
  const page = await (await h.request('/activity', { user: f.owner })).json();
  expect(page.items).toEqual([]);
  expect(page.pagination.total).toBe(0);
});

test('activity pagination and filters remain owner-scoped and ordered', async () => {
  const f = await twoOwners();
  await addEvent(h.sql, f.own, 'open', new Date(Date.UTC(2026, 0, 1, 0, 1)));
  await addEvent(h.sql, f.own, 'open', new Date(Date.UTC(2026, 0, 1, 0, 2)));
  await addEvent(h.sql, f.own, 'click', new Date(Date.UTC(2026, 0, 1, 0, 3)));
  const page = await (
    await h.request('/activity?limit=1&offset=1&type=open', {
      user: f.owner,
    })
  ).json();
  expect(page.items).toHaveLength(1);
  expect(page.items[0].type).toBe('open');
  expect(page.items[0].messageId).toBe(f.own.id);
  expect(page.pagination).toEqual({
    limit: 1,
    offset: 1,
    total: 2,
    hasMore: false,
  });
  const invalid = await h.request('/activity?offset=10001', {
    user: f.owner,
  });
  expect(invalid.status).toBe(400);
});

test('marking activity read cannot update another owner’s event', async () => {
  const f = await twoOwners();
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES ($1,$2,'open','fixture',$3)",
    [fixtureId(), f.own.id, fixtureId()],
  );
  const response = await h.request('/activity/read', {
    user: f.owner,
    method: 'POST',
    body: {},
  });
  expect(response.status).toBe(200);
  const { rows } = await h.sql(
    'SELECT message_id,read FROM glyph_events WHERE message_id=ANY($1) ORDER BY message_id',
    [[f.own.id, f.foreign.id]],
  );
  expect(rows).toEqual([
    { message_id: f.own.id, read: true },
    { message_id: f.foreign.id, read: false },
  ]);
});

test('settings updates derive the owner from the authenticated identity, not input', async () => {
  const f = await twoOwners();
  await h.sql(
    'INSERT INTO glyph_settings(owner_id,default_track_opens) VALUES ($1,false)',
    [f.other],
  );
  const settings = await (
    await h.request('/settings', { user: f.owner })
  ).json();
  const response = await h.request('/settings', {
    user: f.owner,
    method: 'PATCH',
    body: { ...settings, ownerId: f.other, defaultTrackOpens: true },
  });
  expect(response.status).toBe(200);
  const { rows } = await h.sql(
    'SELECT default_track_opens FROM glyph_settings WHERE owner_id=$1',
    [f.other],
  );
  expect(rows).toEqual([{ default_track_opens: false }]);
  const own = await h.sql(
    'SELECT default_track_opens FROM glyph_settings WHERE owner_id=$1',
    [f.owner],
  );
  expect(own.rows).toEqual([{ default_track_opens: true }]);
});

test('settings reads never substitute another owner’s preferences', async () => {
  const f = await twoOwners();
  await h.sql(
    'INSERT INTO glyph_settings(owner_id,default_track_opens) VALUES ($1,false),($2,true)',
    [f.owner, f.other],
  );
  const settings = await (
    await h.request('/settings', { user: f.owner })
  ).json();
  expect(settings.defaultTrackOpens).toBe(false);
  expect(settings.readOnly).toBe(false);
});

test('native compose identity is scoped to its authenticated owner', async () => {
  const f = await twoOwners();
  const composeKey = 'fixture-cross-owner-compose';
  await h.sql(
    "UPDATE glyph_messages SET status='draft',delivery_source='gmail',native_compose_key=$2 WHERE id=$1",
    [f.foreign.id, composeKey],
  );
  const response = await h.request('/native/prepare', {
    user: f.owner,
    method: 'POST',
    body: {
      composeKey,
      senderEmail: mailbox,
      recipientEmail: 'recipient@example.invalid',
      recipientName: 'Recipient',
      subject: 'Own draft',
      body: 'Own draft',
      urls: [],
      trackOpens: true,
      trackClicks: false,
    },
  });
  const prepared = await response.json();
  expect(response.status).toBe(200);
  expect(prepared.messageId).not.toBe(f.foreign.id);
  const { rows } = await h.sql(
    'SELECT owner_id,subject FROM glyph_messages WHERE id=$1',
    [f.foreign.id],
  );
  expect(rows).toEqual([{ owner_id: f.other, subject: 'Fixture subject' }]);
});
