import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  edge,
  json,
  mailbox,
  serviceHarness,
  defaultProvider,
} from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';
import { storeConversationHeaders } from '../../artifacts/api-server/src/lib/conversation-storage';
let h;
beforeAll(async () => {
  h = await serviceHarness();
});
afterAll(async () => {
  await h?.close();
});

async function record(owner, rfc, refs = [], date = '2026-11-01T12:00:00Z') {
  const m = await messageFixture(h.sql, { ownerId: owner });
  await h.sql(
    'UPDATE glyph_messages SET sent_at=$2, rfc_message_id=$3 WHERE id=$1',
    [m.id, date, `<${rfc}>`],
  );
  await storeConversationHeaders(owner, m.id, [
    { name: 'Message-ID', value: `<${rfc}>` },
    { name: 'From', value: 'author@example.invalid' },
    { name: 'References', value: refs.map((id) => `<${id}>`).join(' ') },
  ]);
  return m;
}
const page = async (owner, path = '/messages') =>
  (await h.request(path, { user: owner })).json();

test('references group before pagination, chronology is correspondence time not creation time', async () => {
  const owner = h.identity();
  const first = await record(
    owner,
    'root@mail.invalid',
    [],
    '2026-11-01T12:00:00Z',
  );
  const reply = await record(
    owner,
    'reply@mail.invalid',
    ['root@mail.invalid'],
    '2026-11-03T12:00:00Z',
  );
  await record(owner, 'separate@mail.invalid', [], '2026-11-02T12:00:00Z');
  const list = await page(owner, '/messages?limit=1');
  expect(list.pagination).toMatchObject({ total: 2, hasMore: true });
  expect(list.items[0]).toMatchObject({
    id: reply.id,
    conversationMessageCount: 2,
  });
  const thread = await page(owner, `/messages/${reply.id}/conversation/0`);
  expect(thread.items.map((m) => m.id)).toEqual([first.id, reply.id]);
  expect(
    (await page(owner, `/messages/${first.id}/conversation/0`)).items,
  ).toEqual(thread.items);
});
test('identical subjects and unknown shared references never join unrelated records', async () => {
  const owner = h.identity();
  await record(owner, 'a@mail.invalid', ['missing@mail.invalid']);
  await record(owner, 'b@mail.invalid', ['missing@mail.invalid']);
  const list = await page(owner);
  expect(list.pagination.total).toBe(2);
  expect(list.items.every((m) => m.conversationMessageCount === 1)).toBe(true);
});
test('late ancestors and a bridge merge both directions without rewriting message events', async () => {
  const owner = h.identity();
  const child = await record(owner, 'child@mail.invalid', [
    'late@mail.invalid',
  ]);
  const other = await record(owner, 'other@mail.invalid');
  const root = await record(owner, 'late@mail.invalid', ['other@mail.invalid']);
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,'open','fixture',$1)`,
    [`event-${child.id}`, child.id],
  );
  const thread = await page(owner, `/messages/${root.id}/conversation/0`);
  expect(new Set(thread.items.map((m) => m.id))).toEqual(
    new Set([child.id, other.id, root.id]),
  );
  expect(thread.items.find((m) => m.id === child.id).opens).toBe(1);
  expect(thread.items.find((m) => m.id === root.id).opens).toBe(0);
  expect((await page(owner)).pagination.total).toBe(1);
});
test('conversation reads and stored metadata cannot cross owner boundaries', async () => {
  const a = h.identity(),
    b = h.identity();
  const original = await record(a, 'shared@mail.invalid');
  const reply = await record(b, 'reply@mail.invalid', ['shared@mail.invalid']);
  expect(
    (await h.request(`/messages/${original.id}/conversation/0`)).status,
  ).toBe(401);
  expect(
    (await h.request(`/messages/${original.id}/conversation/0`, { user: b }))
      .status,
  ).toBe(404);
  await storeConversationHeaders(b, original.id, [
    { name: 'Message-ID', value: '<forged@mail.invalid>' },
  ]);
  expect((await page(a)).items[0].id).toBe(original.id);
  expect((await page(b)).items[0]).toMatchObject({
    id: reply.id,
    conversationMessageCount: 1,
  });
  await expect(
    h.sql(
      'INSERT INTO glyph_message_threads(message_id,conversation_id) VALUES($1,$1)',
      ['missing-message'],
    ),
  ).rejects.toMatchObject({ code: '23503' });
});
test('conversation metadata uses the existing message primary key, not a new owner key', async () => {
  const catalog = await h.sql(`SELECT
    (SELECT count(*)::int FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
      WHERE t.relnamespace=to_regnamespace(current_schema())
      AND t.relname='glyph_messages' AND c.contype='u'
      AND pg_get_constraintdef(c.oid)='UNIQUE (owner_id, id)') AS attachment_support_keys,
    (SELECT count(*)::int FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
      WHERE t.relnamespace=to_regnamespace(current_schema())
      AND t.relname='glyph_message_threads' AND c.contype='f'
      AND c.convalidated AND c.confdeltype='a'
      AND pg_get_constraintdef(c.oid) LIKE 'FOREIGN KEY (message_id) REFERENCES glyph_messages(id)%') AS message_fks,
    (SELECT count(*)::int FROM information_schema.columns
      WHERE table_schema=current_schema() AND table_name='glyph_message_threads'
      AND column_name='owner_id') AS duplicate_owner_columns`);
  expect(catalog.rows[0]).toEqual({
    attachment_support_keys: 1,
    message_fks: 1,
    duplicate_owner_columns: 0,
  });
});
test('colliding conversation keys never expose or merge another owners messages', async () => {
  const a = h.identity();
  const b = h.identity();
  const original = await record(a, 'owner-root@mail.invalid');
  const foreign = await record(b, 'foreign-root@mail.invalid');
  // Simulate a key collision using privileged fixture SQL, not an API input.
  await h.sql(
    'UPDATE glyph_message_threads SET conversation_id=$1 WHERE message_id=$2',
    [original.id, foreign.id],
  );
  const child = await record(a, 'owner-child@mail.invalid', [
    'owner-root@mail.invalid',
  ]);
  const thread = await page(a, `/messages/${original.id}/conversation/0`);
  expect(new Set(thread.items.map((m) => m.id))).toEqual(
    new Set([original.id, child.id]),
  );
  const foreignThread = await page(b, `/messages/${foreign.id}/conversation/0`);
  expect(foreignThread.items.map((m) => m.id)).toEqual([foreign.id]);
  const before = await h.sql(
    'SELECT * FROM glyph_message_threads WHERE message_id=$1',
    [foreign.id],
  );
  await storeConversationHeaders(a, foreign.id, [
    { name: 'Message-ID', value: '<forged@mail.invalid>' },
  ]);
  expect(
    (
      await h.sql('SELECT * FROM glyph_message_threads WHERE message_id=$1', [
        foreign.id,
      ])
    ).rows,
  ).toEqual(before.rows);
  expect(before.rows[0]).not.toHaveProperty('owner_id');
});
test('filters match older members without hiding the newest conversation member', async () => {
  const owner = h.identity();
  const original = await record(owner, 'search-root@mail.invalid');
  await h.sql('UPDATE glyph_messages SET subject=$2 WHERE id=$1', [
    original.id,
    'distinctive keyword',
  ]);
  const reply = await record(
    owner,
    'search-reply@mail.invalid',
    ['search-root@mail.invalid'],
    '2026-11-05T12:00:00Z',
  );
  const list = await page(owner, '/messages?search=distinctive');
  expect(list.items[0]).toMatchObject({
    id: reply.id,
    conversationMessageCount: 2,
  });
  expect(
    (
      await h.request(`/messages/${original.id}/conversation/-1`, {
        user: owner,
      })
    ).status,
  ).toBe(400);
});
test('concurrent ingestion joins one conversation and repeated sync is idempotent', async () => {
  const owner = h.identity();
  const root = await record(owner, 'concurrent@mail.invalid');
  await Promise.all(
    Array.from({ length: 3 }, (_, i) =>
      record(owner, `child-${i}@mail.invalid`, ['concurrent@mail.invalid']),
    ),
  );
  const headers = [{ name: 'Message-ID', value: '<concurrent@mail.invalid>' }];
  await Promise.all([
    storeConversationHeaders(owner, root.id, headers),
    storeConversationHeaders(owner, root.id, headers),
  ]);
  expect((await page(owner)).items[0].conversationMessageCount).toBe(4);
});

test('conversation pagination retains all messages and archived records stay out', async () => {
  const owner = h.identity();
  const root = await record(owner, 'page-root@mail.invalid');
  for (let i = 0; i < 52; i++) {
    const m = await messageFixture(h.sql, { ownerId: owner });
    await h.sql(
      'INSERT INTO glyph_message_threads(message_id,conversation_id) VALUES($1,$2)',
      [m.id, root.id],
    );
  }
  const a = await page(owner, `/messages/${root.id}/conversation/0`);
  const b = await page(owner, `/messages/${root.id}/conversation/50`);
  expect(a.pagination).toMatchObject({ total: 53, hasMore: true });
  expect(a.items).toHaveLength(50);
  expect(b.items).toHaveLength(3);
  expect(new Set([...a.items, ...b.items].map((m) => m.id)).size).toBe(53);
  await h.sql('UPDATE glyph_messages SET archived_at=now() WHERE id=$1', [
    root.id,
  ]);
  expect(
    (await h.request(`/messages/${root.id}/conversation/0`, { user: owner }))
      .status,
  ).toBe(404);
  expect((await page(owner)).items[0].conversationMessageCount).toBe(52);
});

test('legacy headers are recovered in bounded batches through the owner transport', async () => {
  const owner = h.identity();
  const root = await record(owner, 'legacy-root@mail.invalid');
  const old = await messageFixture(h.sql, { ownerId: owner });
  await h.sql('UPDATE glyph_messages SET gmail_id=$2 WHERE id=$1', [
    old.id,
    'legacy-gmail',
  ]);
  edge.proxy.mockImplementation((integration, path) => {
    if (!path.includes('/messages/legacy-gmail?'))
      return defaultProvider(integration, path);
    return json({
      id: 'legacy-gmail',
      payload: {
        headers: [
          { name: 'Message-ID', value: `<${old.id}@example.invalid>` },
          { name: 'References', value: '<legacy-root@mail.invalid>' },
        ],
      },
    });
  });
  const { syncConversationHeaders } =
    await import('../../artifacts/api-server/src/lib/conversation-sync');
  expect(await syncConversationHeaders(owner)).toMatchObject({
    checked: 1,
    mayHaveMore: false,
  });
  expect(
    (await page(owner, `/messages/${root.id}/conversation/0`)).items,
  ).toHaveLength(2);
  expect(await syncConversationHeaders(owner)).toMatchObject({ checked: 0 });
  edge.proxy.mockImplementation(defaultProvider);
});

test('conversation recovery yields before another read and resumes without losing stored headers', async () => {
  const owner = h.identity();
  const m = await messageFixture(h.sql, { ownerId: owner });
  await h.sql('UPDATE glyph_messages SET gmail_id=$2 WHERE id=$1', [
    m.id,
    'budget-gmail',
  ]);
  const { syncConversationHeaders } =
    await import('../../artifacts/api-server/src/lib/conversation-sync');
  const callsBefore = edge.proxy.mock.calls.length;
  expect(await syncConversationHeaders(owner, () => false)).toEqual({
    checked: 0,
    mayHaveMore: true,
  });
  // Mailbox verification may read the profile; no message metadata is requested.
  expect(
    edge.proxy.mock.calls
      .slice(callsBefore)
      .some(([, path]) => path.includes('/messages/')),
  ).toBe(false);
  edge.proxy.mockImplementation((integration, path) =>
    path.includes('/messages/budget-gmail?')
      ? json({
          id: 'budget-gmail',
          payload: {
            headers: [{ name: 'Message-ID', value: '<budget@mail.invalid>' }],
          },
        })
      : defaultProvider(integration, path),
  );
  try {
    expect(await syncConversationHeaders(owner)).toEqual({
      checked: 1,
      mayHaveMore: false,
    });
    expect(await syncConversationHeaders(owner)).toEqual({
      checked: 0,
      mayHaveMore: false,
    });
  } finally {
    edge.proxy.mockImplementation(defaultProvider);
  }
});

test('received replies store correspondence once and keep reply signals on the original', async () => {
  const owner = h.identity();
  const original = await record(owner, 'detected-root@mail.invalid');
  const reply = {
    id: `received-${owner}`,
    internalDate: String(Date.parse('2026-11-02T12:00:00Z')),
    labelIds: ['INBOX'],
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: 'recipient@example.invalid' },
        { name: 'To', value: mailbox },
        { name: 'Message-ID', value: `<${owner}@reply.invalid>` },
        { name: 'In-Reply-To', value: '<detected-root@mail.invalid>' },
      ],
      body: {
        data: Buffer.from('Received reply content').toString('base64url'),
      },
    },
  };
  edge.proxy.mockImplementation((integration, path) => {
    if (path.includes('/messages?'))
      return json({ messages: [{ id: reply.id }] });
    if (path.includes(`/messages/${reply.id}?`)) return json(reply);
    return defaultProvider(integration, path);
  });
  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies');
  expect((await syncReplies(owner)).repliesDetected).toBe(1);
  edge.now += 26_000;
  expect((await syncReplies(owner)).repliesDetected).toBe(0);
  const thread = await page(owner, `/messages/${original.id}/conversation/0`);
  expect(thread.items).toHaveLength(2);
  expect(thread.items[0]).toMatchObject({ id: original.id, replies: 1 });
  expect(thread.items[1]).toMatchObject({
    body: 'Received reply content',
    replies: 0,
    trackOpens: false,
  });
  edge.proxy.mockImplementation(defaultProvider);
});

test('readiness rejects a missing conversation ownership foreign key', async () => {
  const { createReadinessProbe } =
    await import('../../artifacts/api-server/src/lib/database-readiness');
  const probe = createReadinessProbe(
    async () => ({
      query: ({ text }) => h.sql(text),
      release() {},
    }),
    { cacheMs: 0 },
  );
  expect(await probe()).toBe(true);
  const result = await h.sql(`SELECT c.conname FROM pg_constraint c
    JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname='glyph_message_threads' AND c.contype='f'`);
  const name = result.rows[0].conname;
  expect(name).toMatch(/^[a-z_]+$/);
  await h.sql(`ALTER TABLE glyph_message_threads DROP CONSTRAINT "${name}"`);
  expect(await probe()).toBe(false);
});
