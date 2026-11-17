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
  await h.sql('UPDATE glyph_messages SET gmail_id=$2, sent_at=$3 WHERE id=$1', [
    m.id,
    `gmail-${m.id}`,
    new Date(edge.now - 60_000),
  ]);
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

const sendCalls = () =>
  edge.proxy.mock.calls.filter(([, path]) => path.endsWith('/messages/send'));
async function savedReply() {
  const owner = h.identity(),
    parent = await original(owner);
  provider(parent);
  const draft = await (await reply(owner, parent, true)).json();
  const saved = await h.request(`/messages/${draft.id}`, {
    user: owner,
    method: 'PATCH',
    body: edit(draft),
  });
  expect(saved.status).toBe(200);
  return { owner, parent, draft };
}
async function expectUnsent(owner, id, status = 'draft') {
  const row = await h.request(`/messages/${id}`, { user: owner });
  expect(row.status).toBe(200);
  expect((await row.json()).message).toMatchObject({ status, isReply: true });
  expect(sendCalls()).toHaveLength(0);
  expect(
    (await h.sql('SELECT id FROM glyph_events WHERE message_id=$1', [id])).rows,
  ).toEqual([]);
}

for (const metadata of [
  { threadId: 123 },
  { threadId: '  ' },
  { payload: null },
  {
    payload: {
      headers: { name: 'From', value: 'wrong-shape@example.invalid' },
    },
  },
  { payload: { headers: [null] } },
  { payload: { headers: [{ name: 'From', value: 12 }] } },
]) {
  test(`malformed Gmail metadata fails closed: ${JSON.stringify(metadata)}`, async () => {
    const owner = h.identity(),
      parent = await original(owner);
    provider(parent, metadata);
    const response = await reply(owner, parent);
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain('metadata');
    expect(
      (await h.sql('SELECT id FROM glyph_messages WHERE owner_id=$1', [owner]))
        .rows,
    ).toEqual([{ id: parent.id }]);
    expect(sendCalls()).toHaveLength(0);
  });
}

test('invalid JSON from Gmail is a controlled 502 without writing a draft', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  edge.proxy.mockImplementation((integration, path) =>
    path.includes('/messages/')
      ? new Response('{invalid')
      : defaultProvider(integration, path),
  );
  expect((await reply(owner, parent)).status).toBe(502);
  expect(
    (
      await h.sql(
        'SELECT count(*)::int AS n FROM glyph_messages WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].n,
  ).toBe(1);
  expect(sendCalls()).toHaveLength(0);
});

for (const body of [{}, { replyAll: 'true' }, { replyAll: null }]) {
  test(`reply contract rejects malformed mode ${JSON.stringify(body)} before message reads`, async () => {
    const owner = h.identity(),
      parent = await original(owner);
    const response = await h.request(`/messages/${parent.id}/reply`, {
      user: owner,
      method: 'POST',
      body,
    });
    expect(response.status).toBe(400);
    // Account authentication may read /profile; malformed input cannot read a message.
    expect(
      edge.proxy.mock.calls.filter(([, path]) => path.includes('/messages/')),
    ).toEqual([]);
  });
}

test('caller-supplied ownership, recipients and threading headers cannot choose the reply target', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  provider(parent);
  const response = await h.request(`/messages/${parent.id}/reply`, {
    user: owner,
    method: 'POST',
    body: {
      replyAll: false,
      ownerId: h.identity(),
      threadId: 'forged',
      toEmails: ['attacker@example.invalid'],
      bccEmails: ['secret@example.invalid'],
      references: ['forged@example.invalid'],
    },
  });
  expect(response.status).toBe(201);
  const draft = await response.json();
  expect(draft.toEmails).toEqual(['author@example.invalid']);
  expect(draft.bccEmails).toEqual([]);
  const stored = await h.sql(
    'SELECT m.owner_id,t.reference_ids FROM glyph_messages m JOIN glyph_message_threads t ON t.message_id=m.id WHERE m.id=$1',
    [draft.id],
  );
  expect(stored.rows).toEqual([
    { owner_id: owner, reference_ids: [`${parent.id}@example.invalid`] },
  ]);
});

test('archiving the parent after draft creation prevents sending without losing the draft', async () => {
  const { owner, parent, draft } = await savedReply();
  await h.sql('UPDATE glyph_messages SET archived_at=now() WHERE id=$1', [
    parent.id,
  ]);
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(409);
  await expectUnsent(owner, draft.id);
});

test('a changed Gmail RFC reference prevents sending to an unrelated thread', async () => {
  const { owner, parent, draft } = await savedReply();
  provider(parent, {
    payload: {
      headers: [
        { name: 'Message-ID', value: '<replacement@example.invalid>' },
        { name: 'From', value: 'author@example.invalid' },
      ],
    },
  });
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(409);
  await expectUnsent(owner, draft.id);
});

test('a forged cross-owner parent reference cannot authorize Gmail access or send', async () => {
  const { owner, draft } = await savedReply();
  const foreign = await original(h.identity());
  edge.proxy.mockClear();
  await h.sql(
    'UPDATE glyph_message_threads SET reference_ids=$2 WHERE message_id=$1',
    [draft.id, [`${foreign.id}@example.invalid`]],
  );
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(409);
  expect(
    edge.proxy.mock.calls.some(([, path]) =>
      path.includes(`/messages/gmail-${foreign.id}`),
    ),
  ).toBe(false);
  await expectUnsent(owner, draft.id);
});

test('malformed metadata at send time leaves the saved reply and signals intact', async () => {
  const { owner, parent, draft } = await savedReply();
  provider(parent, { payload: { headers: null } });
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(502);
  await expectUnsent(owner, draft.id);
});

test('an interrupted reply send remains uncertain and a repeated action never resubmits', async () => {
  const { owner, draft } = await savedReply();
  const previous = edge.proxy.getMockImplementation();
  edge.proxy.mockImplementation((...args) => {
    if (args[1].endsWith('/messages/send'))
      throw new Error('Response interrupted');
    return previous(...args);
  });
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(502);
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(409);
  expect(sendCalls()).toHaveLength(1);
  const row = await h.sql(
    'SELECT status,body FROM glyph_messages WHERE id=$1',
    [draft.id],
  );
  expect(row.rows).toEqual([
    { status: 'uncertain', body: 'A formatted reply' },
  ]);
  expect(
    (await h.sql('SELECT id FROM glyph_events WHERE message_id=$1', [draft.id]))
      .rows,
  ).toEqual([]);
});

test('two concurrent reply sends submit one correctly threaded Gmail payload', async () => {
  const { owner, parent, draft } = await savedReply();
  const responses = await Promise.all(
    Array.from({ length: 2 }, () =>
      h.request(`/messages/${draft.id}/send`, { user: owner, method: 'POST' }),
    ),
  );
  expect(responses.some((r) => r.status === 200)).toBe(true);
  expect(responses.every((r) => [200, 409].includes(r.status))).toBe(true);
  expect(sendCalls()).toHaveLength(1);
  const payload = JSON.parse(sendCalls()[0][2].body);
  expect(payload.threadId).toBe('verified-thread');
  expect(Buffer.from(payload.raw, 'base64url').toString()).toContain(
    `In-Reply-To: <${parent.id}@example.invalid>`,
  );
  expect(
    (
      await h.sql(
        "SELECT id FROM glyph_events WHERE message_id=$1 AND type='sent'",
        [draft.id],
      )
    ).rows,
  ).toHaveLength(1);
});

test('a second-generation reply preserves the whole RFC ancestry and Gmail thread', async () => {
  const { owner, parent, draft } = await savedReply();
  expect(
    (
      await h.request(`/messages/${draft.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(200);
  const rfc = (
    await h.sql('SELECT rfc_message_id FROM glyph_messages WHERE id=$1', [
      draft.id,
    ])
  ).rows[0].rfc_message_id;
  const previous = edge.proxy.getMockImplementation();
  edge.proxy.mockImplementation((...args) =>
    args[1].includes('/messages/sent-reply?')
      ? json({
          id: 'sent-reply',
          threadId: 'verified-thread',
          payload: {
            headers: [
              { name: 'Message-ID', value: `<${rfc}>` },
              { name: 'References', value: `<${parent.id}@example.invalid>` },
              { name: 'From', value: mailbox },
              { name: 'To', value: 'author@example.invalid' },
              { name: 'Cc', value: 'copy@example.invalid' },
            ],
          },
        })
      : previous(...args),
  );
  const created = await reply(owner, draft, true);
  expect(created.status).toBe(201);
  const followup = await created.json();
  expect(followup.subject).toBe(draft.subject);
  expect(followup.toEmails).toEqual(['author@example.invalid']);
  expect(followup.ccEmails).toEqual(['copy@example.invalid']);
  expect(
    (
      await h.request(`/messages/${followup.id}`, {
        user: owner,
        method: 'PATCH',
        body: edit(followup),
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await h.request(`/messages/${followup.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(200);
  const payload = JSON.parse(sendCalls().at(-1)[2].body);
  const raw = Buffer.from(payload.raw, 'base64url').toString();
  expect(payload.threadId).toBe('verified-thread');
  expect(raw).toContain(`In-Reply-To: <${rfc}>`);
  expect(raw).toContain(
    `References: <${parent.id}@example.invalid>\r\n <${rfc}>`,
  );
});

test('reply drafts get new tracking identity and never inherit body or attachments', async () => {
  const owner = h.identity(),
    parent = await original(owner);
  await h.sql(
    'UPDATE glyph_messages SET body_html=$2, attachments=$3, track_opens=false WHERE id=$1',
    [
      parent.id,
      '<b>Original private body</b>',
      JSON.stringify([
        {
          id: h.identity(),
          name: 'private.txt',
          size: 12,
          contentType: 'text/plain',
        },
      ]),
    ],
  );
  provider(parent);
  const response = await reply(owner, parent);
  expect(response.status).toBe(201);
  const draft = await response.json();
  expect(draft.body).toBe('');
  expect(draft.bodyHtml).toBeNull();
  expect(draft.attachments).toEqual([]);
  expect(draft.trackOpens).toBe(false);
  const tokens = await h.sql(
    'SELECT pixel_token FROM glyph_messages WHERE id=ANY($1::text[])',
    [[parent.id, draft.id]],
  );
  expect(new Set(tokens.rows.map((r) => r.pixel_token)).size).toBe(2);
});

for (const [status, expected] of [
  [400, 'failed'],
  [500, 'uncertain'],
]) {
  test(`Gmail send HTTP ${status} keeps the reply ${expected} and prevents automatic resend`, async () => {
    const { owner, draft } = await savedReply();
    const previous = edge.proxy.getMockImplementation();
    edge.proxy.mockImplementation((...args) =>
      args[1].endsWith('/messages/send')
        ? json({ error: 'Synthetic Gmail rejection' }, status)
        : previous(...args),
    );
    expect(
      (
        await h.request(`/messages/${draft.id}/send`, {
          user: owner,
          method: 'POST',
        })
      ).status,
    ).toBe(502);
    expect(
      (
        await h.request(`/messages/${draft.id}/send`, {
          user: owner,
          method: 'POST',
        })
      ).status,
    ).toBe(409);
    expect(sendCalls()).toHaveLength(1);
    expect(
      (await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [draft.id]))
        .rows,
    ).toEqual([{ status: expected }]);
    expect(
      (
        await h.sql('SELECT id FROM glyph_events WHERE message_id=$1', [
          draft.id,
        ])
      ).rows,
    ).toEqual([]);
  });
}
