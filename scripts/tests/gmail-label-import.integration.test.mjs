import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { edge, json, mailbox } from './helpers/service-harness.mjs';

let h;
beforeAll(async () => {
  h = await (await import('./helpers/service-harness.mjs')).serviceHarness();
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.sql('TRUNCATE glyph_contacts CASCADE');
  edge.now += 180_000;
});

function provider({
  ids = ['label-email'],
  nextPageToken,
  labels = [{ id: 'label-glyph', name: 'Glyph' }],
  fail = false,
  messageLabels = ['label-glyph'],
} = {}) {
  edge.proxy.mockImplementation((_integration, path) => {
    if (path.endsWith('/profile')) return json({ emailAddress: mailbox });
    if (path.endsWith('/labels')) return json({ labels });
    if (path.includes('/messages?'))
      return json({ messages: ids.map((id) => ({ id })), nextPageToken });
    if (path.includes('/messages/')) {
      if (fail) return json({ error: 'unavailable' }, 503);
      const id = path.split('/messages/')[1].split('?')[0];
      return json({
        id,
        internalDate: String(edge.now),
        labelIds: messageLabels,
        payload: {
          mimeType: 'text/plain',
          headers: [
            { name: 'From', value: 'Ada Lovelace <ada@example.invalid>' },
            { name: 'To', value: mailbox },
            { name: 'Message-ID', value: `<${id}@example.invalid>` },
            { name: 'Subject', value: 'Imported correspondence' },
          ],
          body: {
            data: Buffer.from('Actual fixture body').toString('base64url'),
          },
        },
      });
    }
    throw new Error('Unexpected Gmail fixture request');
  });
}

test('label import endpoints require sign-in and same-origin writes', async () => {
  for (const path of ['/contacts', '/label-import'])
    expect((await h.request(path)).status).toBe(401);
  expect(
    (
      await h.request('/label-import', {
        user: h.identity(),
        method: 'POST',
        headers: { origin: 'https://attacker.invalid' },
      })
    ).status,
  ).toBe(403);
});

test('repeated imports create one owner message/contact with no tracking or false sent metrics', async () => {
  provider();
  const user = h.identity();
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(200);
  edge.now += 60_000;
  await h.request('/label-import', { user, method: 'POST' });
  const messages = (
    await h.sql('SELECT * FROM glyph_messages WHERE owner_id=$1', [user])
  ).rows;
  expect(messages).toHaveLength(1);
  expect(
    (
      await h.sql(
        'SELECT message_id, headers_checked FROM glyph_message_threads WHERE message_id=$1',
        [messages[0].id],
      )
    ).rows,
  ).toEqual([{ message_id: messages[0].id, headers_checked: true }]);
  expect(messages[0]).toMatchObject({
    delivery_source: 'import',
    track_opens: false,
    track_clicks: false,
    body: 'Actual fixture body',
  });
  expect(
    (
      await h.sql('SELECT * FROM glyph_events WHERE message_id=$1', [
        messages[0].id,
      ])
    ).rows,
  ).toHaveLength(0);
  const contacts = await (await h.request('/contacts', { user })).json();
  expect(contacts.total).toBe(1);
  expect(contacts.contacts[0]).toMatchObject({
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.invalid',
    emailSuffix: 'example.invalid',
  });
  expect(contacts.contacts[0]).not.toHaveProperty('ownerId');
  const overview = await (await h.request('/overview', { user })).json();
  expect(overview.totalSent).toBe(0);
});

test('shared imported contacts retain separate ownership and private messages', async () => {
  provider();
  const a = h.identity();
  const b = h.identity();
  await h.request('/label-import', { user: a, method: 'POST' });
  const shared = await (await h.request('/contacts', { user: b })).json();
  expect(shared.total).toBe(1);
  expect(shared.contacts[0].canEdit).toBe(false);
  await h.request('/label-import', { user: b, method: 'POST' });
  expect(
    (
      await h.sql(
        'SELECT owner_id FROM glyph_contacts WHERE owner_id=$1 OR owner_id=$2',
        [a, b],
      )
    ).rows,
  ).toHaveLength(2);
  expect(
    (await (await h.request('/contacts?search=Ada', { user: a })).json()).total,
  ).toBe(2);
  expect(
    (await (await h.request('/contacts?search=%25', { user: a })).json()).total,
  ).toBe(0);
  expect((await h.request('/contacts?offset=-1', { user: a })).status).toBe(
    400,
  );
});

test('missing labels do not erase history and labeled drafts are not represented as delivered', async () => {
  provider({ labels: [] });
  const user = h.identity();
  expect(
    (await (await h.request('/label-import', { user, method: 'POST' })).json())
      .status,
  ).toBe('label_missing');
  provider({ messageLabels: ['label-glyph', 'DRAFT'] });
  await h.request('/label-import', { user, method: 'POST' });
  expect(
    (await h.sql('SELECT id FROM glyph_messages WHERE owner_id=$1', [user]))
      .rows,
  ).toHaveLength(0);
});

test('partial pages resume durably and provider failures preserve the cursor and stored records', async () => {
  provider({ nextPageToken: 'second-page' });
  const user = h.identity();
  expect(
    (await (await h.request('/label-import', { user, method: 'POST' })).json())
      .status,
  ).toBe('syncing');
  edge.now += 60_000;
  provider({ ids: ['later-email'], fail: true });
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(502);
  const state = (
    await h.sql(
      'SELECT page_token, status FROM glyph_label_imports WHERE owner_id=$1',
      [user],
    )
  ).rows[0];
  expect(state).toEqual({ page_token: 'second-page', status: 'error' });
  expect(
    edge.proxy.mock.calls.some(([, path]) =>
      path.includes('pageToken=second-page'),
    ),
  ).toBe(true);
  expect(
    (await h.sql('SELECT id FROM glyph_messages WHERE owner_id=$1', [user]))
      .rows,
  ).toHaveLength(1);
});

test('contacts enrich names without duplicating already tracked messages', async () => {
  provider();
  const user = h.identity();
  await h.request('/label-import', { user, method: 'POST' });
  await h.sql(
    "UPDATE glyph_messages SET delivery_source='gmail' WHERE owner_id=$1",
    [user],
  );
  await h.sql(
    "UPDATE glyph_contacts SET first_name='', last_name='' WHERE owner_id=$1",
    [user],
  );
  edge.now += 60_000;
  await h.request('/label-import', { user, method: 'POST' });
  const rows = (
    await h.sql(
      'SELECT delivery_source FROM glyph_messages WHERE owner_id=$1',
      [user],
    )
  ).rows;
  expect(rows).toEqual([{ delivery_source: 'gmail' }]);
  expect(
    (await (await h.request('/contacts', { user })).json()).contacts[0]
      .firstName,
  ).toBe('Ada');
});

test('completed imports avoid repeated full reads, refresh after TTL and remain owner-scoped', async () => {
  provider({ ids: Array.from({ length: 5 }, (_, i) => `cached-${i}`) });
  const a = h.identity();
  const b = h.identity();
  const fullReads = () =>
    edge.proxy.mock.calls.filter(([, path]) => path.includes('/messages/'))
      .length;
  await h.request('/label-import', { user: a, method: 'POST' });
  const initial = fullReads();
  edge.now += 60_000;
  await h.request('/label-import', { user: a, method: 'POST' });
  expect(fullReads()).toBe(initial);
  await h.request('/label-import', { user: b, method: 'POST' });
  expect(fullReads()).toBe(initial + 5);
  edge.now += 5 * 60_000;
  await h.request('/label-import', { user: a, method: 'POST' });
  expect(fullReads()).toBe(initial + 10);
  expect(
    (await h.sql('SELECT id FROM glyph_messages WHERE owner_id=$1', [a])).rows,
  ).toHaveLength(5);
});

test('failed imports are not marked complete and can recover without losing records', async () => {
  provider({ fail: true });
  const user = h.identity();
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(502);
  provider();
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(200);
  expect((await (await h.request('/contacts', { user })).json()).total).toBe(1);
});

test('five-message requests drain a larger label through durable page tokens without skipping records', async () => {
  provider();
  const details = edge.proxy.getMockImplementation();
  const user = h.identity();
  const fullReads = () =>
    edge.proxy.mock.calls.filter(([, path]) => path.includes('/messages/'))
      .length;
  edge.proxy.mockImplementation((integration, path) => {
    if (!path.includes('/messages?')) return details(integration, path);
    const params = new URL(path, 'https://gmail.invalid').searchParams;
    expect(params.get('maxResults')).toBe('5');
    const offset = Number(params.get('pageToken') ?? '0');
    return json({
      messages: Array.from({ length: 5 }, (_, i) => ({
        id: `paged-${offset + i}`,
      })),
      ...(offset < 20 ? { nextPageToken: String(offset + 5) } : {}),
    });
  });
  for (let page = 0; page < 5; page++) {
    const before = fullReads();
    const response = await h.request('/label-import', { user, method: 'POST' });
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe(
      page < 4 ? 'syncing' : 'synced',
    );
    expect(fullReads() - before).toBe(5);
    expect(
      (
        await h.sql(
          'SELECT page_token FROM glyph_label_imports WHERE owner_id=$1',
          [user],
        )
      ).rows[0].page_token,
    ).toBe(page < 4 ? String((page + 1) * 5) : null);
    edge.now += 60_000;
  }
  expect(
    (
      await h.sql('SELECT gmail_id FROM glyph_messages WHERE owner_id=$1', [
        user,
      ])
    ).rows
      .map((row) => row.gmail_id)
      .sort(),
  ).toEqual(Array.from({ length: 25 }, (_, i) => `paged-${i}`).sort());
});

test('a partial resumed batch preserves its cursor and retries without duplicate or lost records', async () => {
  const user = h.identity();
  provider({ ids: ['initial'], nextPageToken: 'resume-here' });
  await h.request('/label-import', { user, method: 'POST' });
  edge.now += 60_000;
  provider({ ids: ['resume-a', 'resume-b'], nextPageToken: 'later-page' });
  const read = edge.proxy.getMockImplementation();
  edge.proxy.mockImplementation((integration, path) =>
    path.includes('/messages/resume-b?')
      ? json({ error: 'unavailable' }, 503)
      : read(integration, path),
  );
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(502);
  expect(
    (
      await h.sql(
        'SELECT page_token, status FROM glyph_label_imports WHERE owner_id=$1',
        [user],
      )
    ).rows[0],
  ).toEqual({ page_token: 'resume-here', status: 'error' });
  provider({ ids: ['resume-a', 'resume-b'], nextPageToken: 'later-page' });
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(200);
  expect(
    (
      await h.sql('SELECT gmail_id FROM glyph_messages WHERE owner_id=$1', [
        user,
      ])
    ).rows
      .map((row) => row.gmail_id)
      .sort(),
  ).toEqual(['initial', 'resume-a', 'resume-b']);
  expect(
    (
      await h.sql(
        'SELECT page_token FROM glyph_label_imports WHERE owner_id=$1',
        [user],
      )
    ).rows[0].page_token,
  ).toBe('later-page');
});

test('oversized provider pages fail without truncating data or advancing the cursor', async () => {
  const user = h.identity();
  const callsBefore = edge.proxy.mock.calls.length;
  provider({
    ids: Array.from({ length: 6 }, (_, i) => `oversized-${i}`),
    nextPageToken: 'must-not-advance',
  });
  expect(
    (await h.request('/label-import', { user, method: 'POST' })).status,
  ).toBe(502);
  expect(
    edge.proxy.mock.calls
      .slice(callsBefore)
      .some(([, path]) => path.includes('/messages/')),
  ).toBe(false);
  expect(
    (
      await h.sql(
        'SELECT page_token, status FROM glyph_label_imports WHERE owner_id=$1',
        [user],
      )
    ).rows[0],
  ).toEqual({ page_token: null, status: 'error' });
  expect(
    (await h.sql('SELECT id FROM glyph_messages WHERE owner_id=$1', [user]))
      .rows,
  ).toHaveLength(0);
});
