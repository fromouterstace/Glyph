import { beforeAll, afterAll, afterEach, test, expect } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  mailbox,
  defaultProvider,
} from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';

let h;
beforeAll(async () => {
  h = await serviceHarness();
});
afterAll(async () => {
  await h?.close();
});
afterEach(() => edge.proxy.mockImplementation(defaultProvider));

async function original(owner) {
  const m = await messageFixture(h.sql, { ownerId: owner, source: 'import' });
  await h.sql(
    'UPDATE glyph_messages SET gmail_id=$2, sent_at=now() WHERE id=$1',
    [m.id, `gmail-${m.id}`],
  );
  return m;
}
async function seedSignal(parent) {
  await h.sql(
    "INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,'open','fixture',$1)",
    [`original-${parent.id}`, parent.id],
  );
}
function provider(parent, overrides = {}) {
  edge.proxy.mockImplementation((integration, path) => {
    if (path.includes(`/messages/gmail-${parent.id}?`))
      return json({
        id: `gmail-${parent.id}`,
        threadId: 'verified-thread',
        payload: {
          headers: [
            { name: 'Message-ID', value: `<${parent.id}@example.invalid>` },
            { name: 'From', value: 'author@example.invalid' },
            { name: 'To', value: `${mailbox}, other@example.invalid` },
            { name: 'Cc', value: 'copy@example.invalid' },
            { name: 'Bcc', value: 'hidden@example.invalid' },
          ],
        },
        ...overrides,
      });
    if (path.endsWith('/messages/send')) return json({ id: 'sent-reply' });
    return defaultProvider(integration, path);
  });
}
async function reply(owner, parent, replyAll = false) {
  return h.request(`/messages/${parent.id}/reply`, {
    user: owner,
    method: 'POST',
    body: { replyAll },
  });
}
const edit = (m, body = 'A formatted reply') => ({
  recipientEmail: m.recipientEmail,
  recipientName: '',
  toEmails: m.toEmails,
  ccEmails: m.ccEmails,
  bccEmails: [],
  subject: m.subject,
  body,
  bodyHtml: `<b>${body}</b>`,
  attachmentIds: [],
  trackOpens: true,
  trackClicks: true,
});

test('reply draft round-trips, sends in Gmail thread and preserves original signals', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  await seedSignal(parent);
  provider(parent);
  const created = await reply(owner, parent, true);
  expect(created.status).toBe(201);
  const draft = await created.json();
  expect(draft.isReply).toBe(true);
  expect(draft.toEmails).toEqual(['author@example.invalid']);
  expect(draft.ccEmails).toEqual([
    'other@example.invalid',
    'copy@example.invalid',
  ]);
  expect(draft.bccEmails).toEqual([]);
  expect(draft.body).toBe('');
  const saved = await h.request(`/messages/${draft.id}`, {
    user: owner,
    method: 'PATCH',
    body: edit(draft),
  });
  expect(saved.status).toBe(200);
  const reopened = await (
    await h.request(`/messages/${draft.id}`, { user: owner })
  ).json();
  expect(reopened.message.isReply).toBe(true);
  expect(reopened.message.bodyHtml).toBe('<b>A formatted reply</b>');
  const sent = await h.request(`/messages/${draft.id}/send`, {
    user: owner,
    method: 'POST',
  });
  expect(sent.status).toBe(200);
  const call = edge.proxy.mock.calls.find(([, path]) =>
    path.endsWith('/messages/send'),
  );
  expect(call).toBeTruthy();
  const payload = JSON.parse(call[2].body);
  expect(payload.threadId).toBe('verified-thread');
  const raw = Buffer.from(payload.raw, 'base64url').toString();
  expect(raw).toContain(`In-Reply-To: <${parent.id}@example.invalid>`);
  expect(raw).toContain(`References: <${parent.id}@example.invalid>`);
  expect(raw).not.toContain('hidden@example.invalid');
  const trail = await (
    await h.request(`/messages/${parent.id}/conversation/0`, { user: owner })
  ).json();
  expect(trail.items.map((m) => m.id)).toEqual([parent.id, draft.id]);
  const events = await h.sql(
    'SELECT message_id, type FROM glyph_events WHERE message_id=ANY($1::text[])',
    [[parent.id, draft.id]],
  );
  expect(events.rows).toEqual(
    expect.arrayContaining([
      { message_id: parent.id, type: 'open' },
      { message_id: draft.id, type: 'sent' },
    ]),
  );
  expect(events.rows).toHaveLength(2);
  const again = await h.request(`/messages/${draft.id}/send`, {
    user: owner,
    method: 'POST',
  });
  expect(again.status).toBe(200);
  expect(
    edge.proxy.mock.calls.filter(([, path]) => path.endsWith('/messages/send')),
  ).toHaveLength(1);
});

test('foreign owners, archived messages and unsent drafts cannot create replies', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  provider(parent);
  expect((await reply(h.identity(), parent)).status).toBe(404);
  expect((await reply(null, parent)).status).toBe(401);
  await h.sql('UPDATE glyph_messages SET status=$2 WHERE id=$1', [
    parent.id,
    'draft',
  ]);
  expect((await reply(owner, parent)).status).toBe(409);
  await h.sql('UPDATE glyph_messages SET archived_at=now() WHERE id=$1', [
    parent.id,
  ]);
  expect((await reply(owner, parent)).status).toBe(404);
});

test('mismatched Gmail metadata fails without creating a draft or sending', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  provider(parent, { id: 'another-gmail-message' });
  expect((await reply(owner, parent)).status).toBe(502);
  const count = await h.sql(
    'SELECT count(*)::int AS n FROM glyph_messages WHERE owner_id=$1',
    [owner],
  );
  expect(count.rows[0].n).toBe(1);
  expect(
    edge.proxy.mock.calls.filter(([, path]) => path.endsWith('/messages/send')),
  ).toHaveLength(0);
});

test('blank replies and subject changes are blocked; provider failure leaves draft unsent', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  provider(parent);
  const draft = await (await reply(owner, parent)).json();
  const blank = await h.request(`/messages/${draft.id}/send`, {
    user: owner,
    method: 'POST',
  });
  expect(blank.status).toBe(400);
  const changed = await h.request(`/messages/${draft.id}`, {
    user: owner,
    method: 'PATCH',
    body: { ...edit(draft), subject: 'Unrelated' },
  });
  expect(changed.status).toBe(409);
  await h.request(`/messages/${draft.id}`, {
    user: owner,
    method: 'PATCH',
    body: edit(draft),
  });
  provider(parent, { threadId: null });
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(502);
  const row = await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [
    draft.id,
  ]);
  expect(row.rows[0].status).toBe('draft');
});
