import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { performance } from 'node:perf_hooks';
import {
  defaultProvider,
  edge,
  gmailConnections,
  json,
} from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';

let h;

beforeAll(async () => {
  h = await (await import('./helpers/service-harness.mjs')).serviceHarness();
});

beforeEach(() => {
  edge.now += 180_000;
  edge.connections.mockResolvedValue(gmailConnections('stable-connection'));
  edge.getUser.mockImplementation(async () => ({
    emailAddresses: [
      {
        emailAddress: 'account-a@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  edge.proxy.mockImplementation(defaultProvider);
});

afterAll(async () => {
  await h?.close();
});

test('overlapping ownership checks share one fresh verification but later calls recheck the mailbox', async () => {
  const { requireMailboxOwner } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const owner = h.identity();
  let email = 'account-a@example.invalid';
  edge.proxy.mockImplementation((_integration, path) =>
    path.endsWith('/profile')
      ? json({ emailAddress: email })
      : defaultProvider(_integration, path),
  );
  const before = edge.proxy.mock.calls.length;
  const results = await Promise.all(
    Array.from({ length: 10 }, () => requireMailboxOwner(owner)),
  );
  expect(new Set(results.map((result) => result.identity)).size).toBe(1);
  expect(edge.proxy.mock.calls.length - before).toBe(1);
  email = 'account-b@example.invalid';
  await expect(requireMailboxOwner(owner)).rejects.toThrow('unavailable');
  expect(edge.proxy.mock.calls.length - before).toBe(2);
});

test('ownership failures are not retained and overlapping owners never share authorization', async () => {
  const { requireMailboxOwner } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const first = h.identity();
  const other = h.identity();
  edge.connections.mockResolvedValue([]);
  const failed = await Promise.allSettled(
    Array.from({ length: 5 }, () => requireMailboxOwner(first)),
  );
  expect(failed.every((result) => result.status === 'rejected')).toBe(true);
  edge.connections.mockResolvedValue(gmailConnections('recovered-connection'));
  edge.proxy.mockImplementation((_integration, path) =>
    path.endsWith('/profile')
      ? json({ emailAddress: 'account-a@example.invalid' })
      : defaultProvider(_integration, path),
  );
  edge.getUser.mockImplementation(async (owner) => ({
    emailAddresses: [
      {
        emailAddress:
          owner === first
            ? 'account-a@example.invalid'
            : 'other@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  const recovered = await Promise.allSettled([
    requireMailboxOwner(first),
    requireMailboxOwner(other),
  ]);
  expect(recovered.map((result) => result.status)).toEqual([
    'fulfilled',
    'rejected',
  ]);
});

test('Sent candidate cache is isolated by mailbox even when connection ID stays the same', async () => {
  const ownerA = 'sent-owner-a';
  const ownerB = 'sent-owner-b';
  const emailA = 'account-a@example.invalid';
  const emailB = 'account-b@example.invalid';
  let activeEmail = emailA;
  const messageA = await messageFixture(h.sql, {
    ownerId: ownerA,
    source: 'gmail',
    status: 'draft',
  });
  const messageB = await messageFixture(h.sql, {
    ownerId: ownerB,
    source: 'gmail',
    status: 'draft',
  });
  const createdA = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [
      messageA.id,
    ])
  ).rows[0].created_at;
  const createdB = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [
      messageB.id,
    ])
  ).rows[0].created_at;
  edge.getUser.mockImplementation(async (userId) => ({
    emailAddresses: [
      {
        emailAddress: userId === ownerA ? emailA : emailB,
        verification: { status: 'verified' },
      },
    ],
  }));
  edge.proxy.mockImplementation((_integration, path) => {
    if (path.endsWith('/profile')) return json({ emailAddress: activeEmail });
    if (path.includes('/messages?'))
      return json({ messages: [{ id: 'shared-sent-id' }] });
    if (path.includes('/messages/shared-sent-id?format=full')) {
      const selected = activeEmail === emailA ? messageA : messageB;
      const createdAt = activeEmail === emailA ? createdA : createdB;
      return json({
        id: 'shared-sent-id',
        internalDate: String(createdAt.getTime() + 1000),
        payload: {
          mimeType: 'text/html',
          body: {
            data: Buffer.from(
              `<img src="https://glyph.example/gmail?glyph=${selected.token}">`,
            ).toString('base64url'),
          },
          headers: [
            { name: 'From', value: activeEmail },
            { name: 'To', value: 'recipient@example.invalid' },
          ],
        },
      });
    }
    return defaultProvider(_integration, path);
  });

  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  expect((await syncNative(ownerA)).confirmed).toBe(1);
  activeEmail = emailB;
  expect((await syncNative(ownerB)).confirmed).toBe(1);
  expect(
    edge.proxy.mock.calls.filter(([, path]) =>
      path.includes('/messages/shared-sent-id?format=full'),
    ),
  ).toHaveLength(2);
  const statuses = await h.sql(
    'SELECT id, status FROM glyph_messages WHERE id=$1 OR id=$2 ORDER BY id',
    [messageA.id, messageB.id],
  );
  expect(statuses.rows.map(({ status }) => status)).toEqual(['sent', 'sent']);
});

test.each(['read count', 'elapsed time'])(
  'native scan resumes after its %s budget without confirming an unread candidate',
  async (budget) => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const owner = h.identity();
    const m = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const createdAt = (
      await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [m.id])
    ).rows[0].created_at;
    const ids = Array.from(
      { length: 6 },
      (_, index) => `budget-${owner}-${index}`,
    );
    const reads = [];
    edge.proxy.mockImplementation((integration, path) => {
      if (path.endsWith('/profile'))
        return json({ emailAddress: 'account-a@example.invalid' });
      if (path.includes('/messages?'))
        return json({ messages: ids.map((id) => ({ id })) });
      const id = ids.find((candidate) =>
        path.includes(`/messages/${candidate}?format=full`),
      );
      if (!id) return defaultProvider(integration, path);
      reads.push(id);
      if (budget === 'elapsed time' && id === ids[0]) now += 1_600;
      return json({
        id,
        internalDate: String(createdAt.getTime() + 1000),
        payload: {
          mimeType: 'text/html',
          body: {
            data: Buffer.from(
              id === ids[5]
                ? `<img src="https://glyph.example/gmail?glyph=${m.token}">`
                : '<p>Unrelated message</p>',
            ).toString('base64url'),
          },
          headers: [
            { name: 'From', value: 'account-a@example.invalid' },
            { name: 'To', value: 'recipient@example.invalid' },
          ],
        },
      });
    });
    try {
      const { syncNative } =
        await import('../../artifacts/api-server/src/lib/gmail-native.ts');
      expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
      expect(reads).toHaveLength(budget === 'read count' ? 5 : 1);
      expect(
        (await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [m.id]))
          .rows[0].status,
      ).toBe('draft');
      now = 0;
      edge.now += 26_000;
      expect(await syncNative(owner)).toEqual({ confirmed: 1, pending: 0 });
      expect(reads).toEqual(ids);
      edge.now += 26_000;
      expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 0 });
      expect(
        (
          await h.sql(
            "SELECT count(*)::int AS count FROM glyph_events WHERE message_id=$1 AND type='sent'",
            [m.id],
          )
        ).rows[0].count,
      ).toBe(1);
    } finally {
      clock.mockRestore();
      edge.proxy.mockImplementation(defaultProvider);
    }
  },
);

test.each(['ownership', 'sent list'])(
  'HTTP sync shares its budget when native %s consumes it and retries skipped replies',
  async (phase) => {
    let now = 0;
    let spent = false;
    let profiles = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const owner = h.identity();
    const draft = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const paths = [];
    edge.proxy.mockImplementation((integration, path) => {
      paths.push(path);
      if (path.endsWith('/profile')) {
        profiles++;
        // The parent router checks mailbox ownership before this handler.
        // The second check belongs to the timed native phase.
        if (!spent && phase === 'ownership' && profiles === 2) {
          spent = true;
          now += 1_600;
        }
        return json({ emailAddress: 'account-a@example.invalid' });
      }
      if (path.includes('/messages?')) {
        if (!spent) {
          spent = true;
          now += 1_600;
        }
        return json({ messages: [{ id: `unread-${owner}` }] });
      }
      if (path.includes(`/messages/unread-${owner}`))
        return json({ id: `unread-${owner}` });
      return defaultProvider(integration, path);
    });
    try {
      const response = await h.request('/native/sync', {
        user: owner,
        method: 'POST',
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        confirmed: 0,
        pending: 1,
        repliesDetected: 0,
        replyCheckPartial: true,
        replyCheckError: null,
      });
      expect(paths.filter((path) => path.endsWith('/profile'))).toHaveLength(3);
      expect(paths.filter((path) => path.includes('/messages?'))).toHaveLength(
        phase === 'ownership' ? 0 : 1,
      );
      expect(paths.some((path) => path.includes('/messages/unread-'))).toBe(
        false,
      );
      expect(
        (
          await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [
            draft.id,
          ])
        ).rows[0].status,
      ).toBe('draft');
      // Immediately retry: native's cached pending result is cheap, but the
      // skipped reply scan must not be cached for the usual 25-second window.
      now = 0;
      const retry = await h.request('/native/sync', {
        user: owner,
        method: 'POST',
      });
      expect(retry.status).toBe(200);
      expect(await retry.json()).toMatchObject({
        pending: 1,
        replyCheckPartial: false,
        replyCheckError: null,
      });
    } finally {
      clock.mockRestore();
      edge.proxy.mockImplementation(defaultProvider);
    }
  },
);

test.each([
  ['allowed', '/native/sync'],
  ['denied', '/native/sync'],
  ['allowed', '/native/sync/'],
  ['denied', '/native/sync/'],
])(
  'HTTP sync separately times the parent ownership guard when %s at %s',
  async (outcome, path) => {
    let now = 0;
    let profiles = 0;
    const events = [];
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const timingModule =
      await import('../../artifacts/api-server/src/lib/operation-timing.ts');
    const original = timingModule.operationTiming;
    const timingSpy = vi
      .spyOn(timingModule, 'operationTiming')
      .mockImplementation((operation, emit, source) =>
        original(
          operation,
          (fields) => {
            events.push(fields);
            emit?.(fields);
          },
          source,
        ),
      );
    const owner = h.identity();
    edge.proxy.mockImplementation((integration, providerPath) => {
      if (providerPath.endsWith('/profile')) {
        profiles++;
        if (profiles === 1) now += 1_600;
        return json({
          emailAddress:
            outcome === 'allowed'
              ? 'account-a@example.invalid'
              : 'not-the-owner@example.invalid',
        });
      }
      return defaultProvider(integration, providerPath);
    });
    try {
      const response = await h.request(path, { user: owner, method: 'POST' });
      expect(response.status).toBe(outcome === 'allowed' ? 200 : 403);
      expect(
        events.filter((event) => event.operation === 'native_sync_ownership'),
      ).toEqual([
        {
          operation: 'native_sync_ownership',
          outcome: outcome === 'allowed' ? 'completed' : 'failed',
          durationMs: 1_600,
          mailboxMs: 1_600,
          providerMs: 0,
          storageMs: 0,
          conversationMs: 0,
        },
      ]);
      if (outcome === 'denied') {
        expect(profiles).toBe(1);
        expect(
          timingSpy.mock.calls.some(
            ([operation]) => operation === 'native_sync_request',
          ),
        ).toBe(false);
      }
    } finally {
      timingSpy.mockRestore();
      clock.mockRestore();
      edge.proxy.mockImplementation(defaultProvider);
    }
  },
);

test('expired reply budgets still reject an unauthorized mailbox', async () => {
  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts');
  const owner = h.identity();
  edge.proxy.mockImplementation((_integration, path) =>
    path.endsWith('/profile')
      ? json({ emailAddress: 'unverified@example.invalid' })
      : defaultProvider(_integration, path),
  );
  await expect(syncReplies(owner, () => false)).rejects.toThrow('unavailable');
});

test.each(['headers', 'body'])(
  'legacy native read cancellation reaches response %s and leaves the draft pending',
  async (phase) => {
    const owner = h.identity();
    const draft = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const controller = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) =>
        ms === 2_000 ? controller.signal : timeout(ms),
      );
    let receivedSignal;
    edge.proxy.mockImplementation((integration, path, init) => {
      if (path.endsWith('/profile'))
        return json({ emailAddress: 'account-a@example.invalid' });
      receivedSignal = init?.signal;
      if (!receivedSignal) throw new Error('Missing transport cancellation');
      if (phase === 'headers') {
        controller.abort(new DOMException('Read timed out', 'TimeoutError'));
        receivedSignal.throwIfAborted();
      }
      return new Response(
        new ReadableStream({
          start(stream) {
            receivedSignal.addEventListener(
              'abort',
              () => stream.error(receivedSignal.reason),
              { once: true },
            );
            controller.abort(
              new DOMException('Read timed out', 'TimeoutError'),
            );
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    });
    try {
      const { syncNative } =
        await import('../../artifacts/api-server/src/lib/gmail-native.ts');
      await expect(syncNative(owner)).rejects.toThrow();
      expect(receivedSignal?.aborted).toBe(true);
      expect(
        (
          await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [
            draft.id,
          ])
        ).rows[0].status,
      ).toBe('draft');
      timeoutSpy.mockRestore();
      edge.proxy.mockImplementation((integration, path) =>
        path.endsWith('/profile')
          ? json({ emailAddress: 'account-a@example.invalid' })
          : defaultProvider(integration, path),
      );
      expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
    } finally {
      timeoutSpy.mockRestore();
    }
  },
);

test('legacy writes do not receive a scan timeout or an automatic replay', async () => {
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const attempts = [];
  edge.proxy.mockImplementation((_integration, path, init) => {
    if (path.endsWith('/profile'))
      return json({ emailAddress: 'account-a@example.invalid' });
    attempts.push(init);
    throw new Error('Uncertain send');
  });
  await expect(
    userGmailRequest(
      h.identity(),
      '/messages/send',
      { method: 'POST', body: '{}' },
      undefined,
      2_000,
    ),
  ).rejects.toThrow('Uncertain send');
  expect(attempts).toHaveLength(1);
  expect(attempts[0].signal).toBeUndefined();
});

test('a timed-out queued legacy read returns without starting provider work', async () => {
  const { requireMailboxOwner, userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const owner = h.identity();
  edge.proxy.mockImplementation((integration, path) =>
    path.endsWith('/profile')
      ? json({ emailAddress: 'account-a@example.invalid' })
      : defaultProvider(integration, path),
  );
  const mailbox = await requireMailboxOwner(owner);
  const held = Promise.withResolvers();
  const started = Promise.withResolvers();
  const controller = new AbortController();
  const timeoutSpy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(controller.signal);
  const provider = vi.fn(() => {
    started.resolve();
    return held.promise;
  });
  edge.proxy.mockImplementation(provider);
  const first = userGmailRequest(
    owner,
    '/messages?first',
    {},
    mailbox.identity,
  );
  await started.promise;
  const queued = userGmailRequest(
    owner,
    '/messages?queued',
    {},
    mailbox.identity,
    2_000,
  );
  const rejected = expect(queued).rejects.toThrow('Read timed out');
  // Let owner revalidation finish and enqueue the second read.
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort(new DOMException('Read timed out', 'TimeoutError'));
  try {
    await rejected;
    expect(provider).toHaveBeenCalledTimes(1);
  } finally {
    held.resolve(json({ messages: [] }));
    await first;
    timeoutSpy.mockRestore();
  }
});

test('reply metadata cache and reply events do not cross mailbox identities', async () => {
  const ownerA = 'reply-owner-a';
  const ownerB = 'reply-owner-b';
  const emailA = 'account-a@example.invalid';
  const emailB = 'account-b@example.invalid';
  const originalA = '<original-a@mail.example>';
  const originalB = '<original-b@mail.example>';
  let activeEmail = emailA;
  const messageA = await messageFixture(h.sql, {
    ownerId: ownerA,
    source: 'gmail',
    status: 'sent',
  });
  const messageB = await messageFixture(h.sql, {
    ownerId: ownerB,
    source: 'gmail',
    status: 'sent',
  });
  for (const [message, original] of [
    [messageA, originalA],
    [messageB, originalB],
  ])
    await h.sql(
      'UPDATE glyph_messages SET sent_at=created_at, rfc_message_id=$2 WHERE id=$1',
      [message.id, original],
    );
  const sentAt = (
    await h.sql('SELECT sent_at FROM glyph_messages WHERE id=$1', [messageA.id])
  ).rows[0].sent_at;
  edge.getUser.mockImplementation(async (userId) => ({
    emailAddresses: [
      {
        emailAddress: userId === ownerA ? emailA : emailB,
        verification: { status: 'verified' },
      },
    ],
  }));
  edge.proxy.mockImplementation((_integration, path) => {
    if (path.endsWith('/profile')) return json({ emailAddress: activeEmail });
    if (path.includes('/messages?'))
      return json({ messages: [{ id: 'shared-reply-id' }] });
    if (path.includes('/messages/shared-reply-id?'))
      return json({
        id: 'shared-reply-id',
        internalDate: String(sentAt.getTime() + 1000),
        labelIds: ['INBOX'],
        payload: {
          headers: [
            { name: 'From', value: 'recipient@example.invalid' },
            { name: 'To', value: activeEmail },
            { name: 'Message-ID', value: '<shared-reply@mail.example>' },
            {
              name: 'In-Reply-To',
              value: activeEmail === emailA ? originalA : originalB,
            },
          ],
        },
      });
    return defaultProvider(_integration, path);
  });

  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts');
  expect((await syncReplies(ownerA)).repliesDetected).toBe(1);
  activeEmail = emailB;
  expect((await syncReplies(ownerB)).repliesDetected).toBe(1);
  expect(
    edge.proxy.mock.calls.filter(([, path]) =>
      path.includes('/messages/shared-reply-id?'),
    ),
  ).toHaveLength(4);
  for (const message of [messageA, messageB]) {
    const result = await h.sql(
      'SELECT COUNT(*)::int AS count FROM glyph_events WHERE message_id=$1 AND type=$2',
      [message.id, 'reply'],
    );
    expect(result.rows[0].count).toBe(1);
  }
});
