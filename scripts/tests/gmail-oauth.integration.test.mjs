import { expect, test, vi } from 'vitest';
import { messageFixture } from '../lib/database-fixture.mjs';
import { gmailScopes } from '../../artifacts/api-server/src/lib/gmail-oauth-config.ts';
import { createGoogleServiceFixture } from './helpers/google-service-fixture.mjs';

const fixture = createGoogleServiceFixture();
const { account, accounts, callback, calls, connect, edge, h, json, start } =
  fixture;

test('HEAD cannot consume OAuth state or exchange a code; GET still completes it', async () => {
  const owner = account();
  const url = await start(owner);
  const state = url.searchParams.get('state');
  const providerCalls = calls.length;
  const response = await callback(owner, state, {
    options: { method: 'HEAD' },
  });
  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('GET');
  expect(await response.text()).toBe('');
  expect(calls).toHaveLength(providerCalls);
  const pending = await h.sql(
    'SELECT claimed_at FROM glyph_gmail_oauth_states WHERE owner_id=$1',
    [owner],
  );
  expect(pending.rows[0].claimed_at).toBeNull();
  const completed = await callback(owner, state);
  expect(completed.status).toBe(303);
  expect(completed.headers.get('location')).toContain('gmail=connected');
});

test('Glyph label import uses the real personal Gmail transport and stores owner-scoped contacts', async () => {
  const owner = await connect(account());
  fixture.mailboxResponse = (_user, target) => {
    const path = new URL(target).pathname;
    if (path.endsWith('/labels'))
      return json({ labels: [{ id: 'glyph-label', name: 'Glyph' }] });
    if (path.endsWith('/messages'))
      return json({ messages: [{ id: 'personal-labeled-message' }] });
    if (path.endsWith('/messages/personal-labeled-message'))
      return json({
        id: 'personal-labeled-message',
        internalDate: String(edge.now),
        labelIds: ['glyph-label'],
        payload: {
          mimeType: 'text/plain',
          headers: [
            { name: 'From', value: 'Grace Hopper <grace@example.invalid>' },
            { name: 'To', value: accounts.get(owner) },
            { name: 'Subject', value: 'Personal label import fixture' },
          ],
          body: { data: Buffer.from('Fixture text').toString('base64url') },
        },
      });
    throw new Error('Unexpected personal Gmail import request');
  };
  const result = await h.request('/label-import', {
    user: owner,
    method: 'POST',
  });
  expect(result.status, await result.clone().text()).toBe(200);
  expect(calls.some((call) => call.target.endsWith('/labels'))).toBe(true);
  const contacts = await (await h.request('/contacts', { user: owner })).json();
  expect(contacts.total).toBe(1);
  expect(contacts.contacts[0]).toMatchObject({
    firstName: 'Grace',
    lastName: 'Hopper',
    email: 'grace@example.invalid',
    emailSuffix: 'example.invalid',
  });
  const sharedContacts = await (
    await h.request('/contacts', { user: account() })
  ).json();
  expect(sharedContacts.total).toBe(1);
  expect(sharedContacts.contacts[0].canEdit).toBe(false);
});

test('personal label discovery keeps writes, unexpected paths and cross-owner access blocked', async () => {
  const owner = await connect(account());
  const [{ generation }] = (
    await h.sql(
      'SELECT generation FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows;
  const { personalGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-transport.ts');
  const before = calls.length;
  for (const [path, method] of [
    ['/labels', 'POST'],
    ['/labels', 'PATCH'],
    ['/labels', 'DELETE'],
    ['/labels/another-label', 'GET'],
    ['/labels?unexpected=value', 'GET'],
    ['/labels#fragment', 'GET'],
    ['//attacker.invalid/labels', 'GET'],
  ])
    await expect(
      personalGmailRequest(owner, generation, path, { method }),
    ).rejects.toMatchObject({ status: 400 });
  await expect(
    personalGmailRequest(account(), generation, '/labels'),
  ).rejects.toThrow();
  expect(calls).toHaveLength(before);
  fixture.mailboxResponse = () => json({ labels: [] });
  expect(
    await (
      await personalGmailRequest(owner, generation, '/labels', {
        method: 'GET',
      })
    ).json(),
  ).toEqual({ labels: [] });
});

test('authorization is explicit, same-origin, session-bound and uses PKCE with only Gmail read/send scopes', async () => {
  const owner = account();
  expect((await h.request('/gmail/authorization')).status).toBe(401);
  expect(
    (
      await h.request('/gmail/authorization', {
        user: owner,
        session: null,
        method: 'POST',
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await h.request('/gmail/authorization', {
        user: owner,
        method: 'POST',
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  const url = await start(owner);
  expect(url.origin).toBe('https://accounts.google.com');
  expect(url.searchParams.get('scope').split(' ')).toEqual(gmailScopes);
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('redirect_uri')).toBe(
    'https://glyph.example/api/glyph/gmail/oauth/callback',
  );
  const state = url.searchParams.get('state');
  expect((await callback(account(), state)).headers.get('location')).toContain(
    'gmail=failed',
  );
  expect(
    (
      await callback(owner, state, { options: { session: 'other-session' } })
    ).headers.get('location'),
  ).toContain('gmail=failed');
  expect(calls).toHaveLength(0);
  const result = await callback(owner, state);
  expect(result.headers.get('location')).toContain('gmail=connected');
  const tokenBody = new URLSearchParams(
    calls.find((call) => call.target.endsWith('/token')).init.body,
  );
  const { createHash } = await import('node:crypto');
  expect(
    createHash('sha256')
      .update(tokenBody.get('code_verifier'))
      .digest('base64url'),
  ).toBe(url.searchParams.get('code_challenge'));
  expect((await callback(owner, state)).headers.get('location')).toContain(
    'gmail=failed',
  );
  expect(calls.filter((call) => call.target.endsWith('/token'))).toHaveLength(
    1,
  );
});

test('states expire, denied grants are single-use, and partial scopes or a mismatched email never connect', async () => {
  const owner = account();
  const expired = await start(owner);
  edge.now += 10 * 60_000 + 1;
  expect(
    (await callback(owner, expired.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  const denied = await start(owner);
  expect(
    (
      await callback(owner, denied.searchParams.get('state'), {
        query: { error: 'access_denied' },
      })
    ).headers.get('location'),
  ).toContain('gmail=denied');
  fixture.scopes = [gmailScopes[1]];
  const partial = await start(owner);
  expect(
    (await callback(owner, partial.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  fixture.scopes = gmailScopes;
  edge.getUser.mockResolvedValue({ emailAddresses: [] });
  const mismatch = await start(owner);
  expect(
    (await callback(owner, mismatch.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  expect(
    (
      await h.sql(
        'SELECT owner_id FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows,
  ).toHaveLength(0);
});

test('tokens are encrypted at rest and authenticated to their owner; status never exposes credentials', async () => {
  const owner = await connect(account());
  const retained = await h.sql(
    'SELECT encrypted_verifier, expires_at, claimed_at FROM glyph_gmail_oauth_states WHERE owner_id=$1',
    [owner],
  );
  expect(retained.rows).toHaveLength(1);
  expect(retained.rows[0].encrypted_verifier).toBe('');
  expect(new Date(retained.rows[0].expires_at).getTime()).toBe(0);
  expect(retained.rows[0].claimed_at).not.toBeNull();
  const other = account();
  const [{ encrypted_tokens: encrypted }] = (
    await h.sql(
      'SELECT encrypted_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows;
  expect(encrypted).not.toContain('access:');
  expect(encrypted).not.toContain('refresh:');
  const { openGmailSecret } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-config.ts');
  expect(JSON.parse(openGmailSecret(encrypted, owner)).refreshToken).toBe(
    `refresh:${owner}`,
  );
  expect(() => openGmailSecret(encrypted, other)).toThrow('cannot be read');
  const status = await h.request('/gmail/authorization', { user: owner });
  const text = await status.text();
  expect(JSON.parse(text)).toMatchObject({
    connected: true,
    email: accounts.get(owner),
    kind: 'personal',
  });
  expect(text).not.toMatch(/accessToken|refreshToken|encrypted|secret/i);
  const foreign = await h.request('/gmail/authorization', { user: other });
  expect(await foreign.text()).not.toContain(accounts.get(owner));
});

test('two owners send using only their own Gmail token and sender address', async () => {
  const owners = [await connect(account()), await connect(account())];
  const raws = new Map();
  fixture.mailboxResponse = (owner, url, init) => {
    expect(url).toContain('/messages/send');
    raws.set(
      owner,
      Buffer.from(JSON.parse(init.body).raw, 'base64url').toString(),
    );
    return json({ id: `gmail-sent-${owner}` });
  };
  edge.proxy.mockClear();
  for (const owner of owners) {
    const message = await messageFixture(h.sql, {
      ownerId: owner,
      status: 'draft',
    });
    const response = await h.request(`/messages/${message.id}/send`, {
      user: owner,
      method: 'POST',
    });
    expect(response.status, await response.clone().text()).toBe(200);
  }
  for (const owner of owners) {
    expect(raws.get(owner)).toContain(`From: ${accounts.get(owner)}`);
    expect(raws.get(owner)).not.toContain(
      accounts.get(owners.find((id) => id !== owner)),
    );
  }
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('extension preparation rejects another Gmail From account and cannot access another owner message', async () => {
  const owner = await connect(account());
  const other = await connect(account());
  const body = {
    composeKey: 'oauth-compose-isolation',
    senderEmail: accounts.get(other),
    recipientEmail: 'recipient@example.invalid',
    recipientName: '',
    subject: 'Personal Gmail',
    body: 'Tracked',
    urls: [],
    trackOpens: true,
    trackClicks: false,
  };
  expect(
    (await h.request('/native/prepare', { user: owner, method: 'POST', body }))
      .status,
  ).toBe(403);
  body.senderEmail = accounts.get(owner);
  const response = await h.request('/native/prepare', {
    user: owner,
    method: 'POST',
    body,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const foreign = await messageFixture(h.sql, {
    ownerId: other,
    status: 'draft',
  });
  expect(
    (
      await h.request(`/messages/${foreign.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(404);
});

test('healthy Gmail reads avoid locking transactions while writes retain their existing path', async () => {
  const owner = await connect(account());
  const { db } = await import('@workspace/db');
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const transaction = vi.spyOn(db, 'transaction');
  const before = calls.length;
  try {
    for (let index = 0; index < 10; index++)
      expect((await userGmailRequest(owner, '/messages')).status).toBe(200);
    expect(transaction).not.toHaveBeenCalled();
    expect(calls.slice(before)).toHaveLength(10);
    expect(
      calls.slice(before).every((call) => call.target.endsWith('/messages')),
    ).toBe(true);
    await userGmailRequest(owner, '/messages/send', {
      method: 'POST',
      body: '{}',
    });
    expect(transaction).toHaveBeenCalledTimes(1);
  } finally {
    transaction.mockRestore();
  }
});

test('read fast path rechecks disconnection and generation without serving a cached credential', async () => {
  const owner = await connect(account());
  const { personalGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-transport.ts');
  const old = (
    await h.sql(
      'SELECT generation FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows[0].generation;
  expect((await personalGmailRequest(owner, old, '/messages')).status).toBe(
    200,
  );
  await connect(owner);
  const before = calls.length;
  await expect(personalGmailRequest(owner, old, '/messages')).rejects.toThrow(
    'disconnected or changed',
  );
  expect(calls).toHaveLength(before);
  await h.sql(
    'UPDATE glyph_gmail_connections SET encrypted_tokens=NULL WHERE owner_id=$1',
    [owner],
  );
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'unavailable',
  );
  expect(calls).toHaveLength(before);
});

test('token refresh is serialized, reconnect preserves reply identity, and revoked grants never fall back', async () => {
  const owner = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  edge.now += 3_600_000;
  const count = () =>
    calls.filter((call) => call.target.endsWith('/token')).length;
  const before = count();
  await Promise.all([
    userGmailRequest(owner, '/messages'),
    userGmailRequest(owner, '/messages'),
  ]);
  expect(count() - before).toBe(1);
  const old = (
    await h.sql(
      'SELECT generation, reply_identity FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  await connect(owner);
  const next = (
    await h.sql(
      'SELECT generation, reply_identity FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  expect(next.generation).not.toBe(old.generation);
  expect(next.reply_identity).toBe(old.reply_identity);
  edge.now += 3_600_000;
  fixture.refreshStatus = 400;
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow('revoked');
  expect(
    (
      await h.sql(
        'SELECT encrypted_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].encrypted_tokens,
  ).toBeNull();
  edge.proxy.mockClear();
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'unavailable',
  );
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('disconnect is owner-scoped, clears pending callbacks, preserves records and reports revocation failure honestly', async () => {
  const owner = await connect(account());
  const other = await connect(account());
  const message = await messageFixture(h.sql, { ownerId: owner });
  const pending = await start(owner);
  fixture.revokeStatus = 503;
  const response = await h.request('/gmail/authorization', {
    user: owner,
    method: 'DELETE',
  });
  expect(await response.json()).toEqual({
    disconnected: true,
    revocationConfirmed: false,
  });
  expect(
    (await h.sql('SELECT id FROM glyph_messages WHERE id=$1', [message.id]))
      .rows,
  ).toHaveLength(1);
  expect(
    (
      await h
        .request('/gmail/authorization', { user: other })
        .then((r) => r.json())
    ).connected,
  ).toBe(true);
  expect(
    (await callback(owner, pending.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  expect(
    (
      await h
        .request('/gmail/authorization', { user: owner })
        .then((r) => r.json())
    ).connected,
  ).toBe(false);
});

test('a personal mailbox binding cannot be switched by reconnecting with another verified address', async () => {
  const owner = await connect(account());
  const original = accounts.get(owner);
  accounts.set(owner, `changed-${owner}@example.invalid`);
  const url = await start(owner);
  expect(
    (await callback(owner, url.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  expect(
    (
      await h.sql(
        'SELECT email FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].email,
  ).toBe(original);
});

test('read throttling is mailbox-scoped and writes are not retried after rejection or transport loss', async () => {
  const owner = await connect(account());
  const other = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  fixture.mailboxResponse = (id) =>
    id === owner ? json({}, 429, { 'Retry-After': '120' }) : json({});
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'rate-limited',
  );
  expect((await userGmailRequest(other, '/messages')).ok).toBe(true);
  const before = calls.length;
  expect(
    (
      await userGmailRequest(owner, '/messages/send', {
        method: 'POST',
        body: '{}',
      })
    ).status,
  ).toBe(429);
  expect(calls.length - before).toBe(1);
  fixture.mailboxResponse = () => {
    throw new Error('transport loss');
  };
  const beforeLoss = calls.length;
  await expect(
    userGmailRequest(other, '/messages/send', { method: 'POST', body: '{}' }),
  ).rejects.toThrow('temporarily unavailable');
  expect(calls.length - beforeLoss).toBe(1);
});

test.each(['headers', 'body'])(
  'native scan cancellation reaches personal Google response %s without confirming or revoking',
  async (phase) => {
    const owner = await connect(account());
    const draft = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const started = Promise.withResolvers();
    const controller = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) =>
        ms === 2_000 ? controller.signal : timeout(ms),
      );
    let reads = 0;
    fixture.mailboxResponse = (_owner, _target, init) => {
      reads++;
      started.resolve(init.signal);
      if (phase === 'headers')
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener(
            'abort',
            () => reject(init.signal.reason),
            { once: true },
          );
        });
      return new Response(
        new ReadableStream({
          start(stream) {
            init.signal.addEventListener(
              'abort',
              () => stream.error(init.signal.reason),
              { once: true },
            );
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    };
    try {
      const { syncNative } =
        await import('../../artifacts/api-server/src/lib/gmail-native.ts');
      const failed = expect(syncNative(owner)).rejects.toThrow();
      const signal = await started.promise;
      expect(signal.aborted).toBe(false);
      controller.abort(new DOMException('Read timed out', 'TimeoutError'));
      await failed;
      expect(signal.aborted).toBe(true);
      expect(reads).toBe(1);
      expect(
        (
          await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [
            draft.id,
          ])
        ).rows[0].status,
      ).toBe('draft');
      expect(
        (
          await h.sql(
            'SELECT encrypted_tokens IS NOT NULL AS connected FROM glyph_gmail_connections WHERE owner_id=$1',
            [owner],
          )
        ).rows[0].connected,
      ).toBe(true);
      timeoutSpy.mockRestore();
      fixture.mailboxResponse = () => json({ messages: [] });
      // Failed native scans are not cached; retry can run immediately.
      expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
    } finally {
      timeoutSpy.mockRestore();
    }
  },
);

test('cancelled personal reply searches return partial checks and allow later recovery', async () => {
  const owner = await connect(account());
  await messageFixture(h.sql, { ownerId: owner, source: 'web' });
  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts');
  const controller = new AbortController();
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const timeoutSpy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) =>
      ms === 2_000 ? controller.signal : timeout(ms),
    );
  fixture.mailboxResponse = (_owner, _target, init) => {
    controller.abort(new DOMException('Read timed out', 'TimeoutError'));
    init.signal.throwIfAborted();
  };
  try {
    expect(await syncReplies(owner)).toMatchObject({
      repliesDetected: 0,
      replyCheckPartial: true,
      replyCheckError: expect.stringContaining('temporarily unavailable'),
    });
    timeoutSpy.mockRestore();
    edge.now += 26_000;
    fixture.mailboxResponse = () => json({ messages: [] });
    expect(await syncReplies(owner)).toEqual({
      repliesDetected: 0,
      replyCheckPartial: false,
      replyCheckError: null,
    });
  } finally {
    timeoutSpy.mockRestore();
  }
});

test('personal sync read deadlines cancel queued calls without waiting for an active read', async () => {
  const owner = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const active = Promise.withResolvers();
  const started = Promise.withResolvers();
  const queued = Promise.withResolvers();
  const controller = new AbortController();
  let reads = 0;
  fixture.mailboxResponse = () => {
    reads++;
    started.resolve();
    return active.promise;
  };
  const first = userGmailRequest(owner, '/messages');
  await started.promise;
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const timeoutSpy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) => {
      if (ms !== 2_000) return timeout(ms);
      queued.resolve();
      return controller.signal;
    });
  try {
    const cancelled = expect(
      userGmailRequest(owner, '/messages', {}, undefined, 2_000),
    ).rejects.toThrow('Read timed out');
    await queued.promise;
    // Allow the caller to enter the read gate, but leave the active read open.
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort(new DOMException('Read timed out', 'TimeoutError'));
    await cancelled;
    expect(reads).toBe(1);
    expect(
      (
        await h.sql(
          'SELECT encrypted_tokens IS NOT NULL AS connected FROM glyph_gmail_connections WHERE owner_id=$1',
          [owner],
        )
      ).rows[0].connected,
    ).toBe(true);
  } finally {
    timeoutSpy.mockRestore();
    active.resolve(json({ messages: [] }));
    await first;
  }
  fixture.mailboxResponse = () => {
    reads++;
    return json({ messages: [] });
  };
  expect((await userGmailRequest(owner, '/messages')).ok).toBe(true);
  expect(reads).toBe(2);
});

test('personal Gmail shorter read timeouts never apply to sends and sends are not retried', async () => {
  const owner = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
  let sends = 0;
  fixture.mailboxResponse = (_owner, _target, init) => {
    sends++;
    expect(init.method).toBe('POST');
    throw new Error('Synthetic send transport failure');
  };
  try {
    await expect(
      userGmailRequest(
        owner,
        '/messages/send',
        { method: 'POST', body: '{}' },
        undefined,
        2_000,
      ),
    ).rejects.toThrow('temporarily unavailable');
    expect(sends).toBe(1);
    expect(timeoutSpy.mock.calls.map(([ms]) => ms)).toEqual([10_000]);
  } finally {
    timeoutSpy.mockRestore();
  }
});

test('Sent and reply scans use the owner mailbox even when Google message IDs overlap', async () => {
  const owners = [await connect(account()), await connect(account())];
  const originals = new Map();
  const drafts = new Map();
  for (const owner of owners) {
    const draft = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const original = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'web',
    });
    await h.sql('UPDATE glyph_messages SET sent_at=created_at WHERE id=$1', [
      original.id,
    ]);
    const created = (
      await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [
        draft.id,
      ])
    ).rows[0].created_at;
    drafts.set(owner, { ...draft, created });
    originals.set(owner, original);
  }
  fixture.mailboxResponse = (owner, target) => {
    const url = new URL(target);
    const draft = drafts.get(owner);
    const original = originals.get(owner);
    if (
      url.searchParams.get('format') === 'full' &&
      url.pathname.endsWith('/overlapping-sent-id')
    )
      return json({
        id: 'overlapping-sent-id',
        internalDate: String(draft.created.getTime() + 1000),
        payload: {
          mimeType: 'text/html',
          body: {
            data: Buffer.from(
              `<img src="https://glyph.example/gmail?glyph=${draft.token}">`,
            ).toString('base64url'),
          },
          headers: [
            { name: 'From', value: accounts.get(owner) },
            { name: 'To', value: 'recipient@example.invalid' },
            { name: 'Message-ID', value: `<sent-${owner}@example.invalid>` },
          ],
        },
      });
    if (url.pathname.endsWith('/overlapping-reply-id'))
      return json({
        id: 'overlapping-reply-id',
        internalDate: String(draft.created.getTime() + 2000),
        labelIds: ['INBOX'],
        payload: {
          headers: [
            { name: 'From', value: 'recipient@example.invalid' },
            { name: 'To', value: accounts.get(owner) },
            { name: 'Message-ID', value: '<reply@example.invalid>' },
            { name: 'In-Reply-To', value: `<${original.id}@example.invalid>` },
          ],
        },
      });
    return json({
      messages: [
        {
          id: url.searchParams.get('q').startsWith('in:sent')
            ? 'overlapping-sent-id'
            : 'overlapping-reply-id',
        },
      ],
    });
  };
  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts');
  for (const owner of owners) {
    expect((await syncNative(owner)).confirmed).toBe(1);
    expect((await syncReplies(owner)).repliesDetected).toBe(1);
  }
  for (const owner of owners) {
    const replies = await h.sql(
      "SELECT e.message_id FROM glyph_events e JOIN glyph_messages m ON m.id=e.message_id WHERE m.owner_id=$1 AND e.type='reply'",
      [owner],
    );
    expect(replies.rows.map((row) => row.message_id)).toEqual([
      originals.get(owner).id,
    ]);
    const thread = await h.request(
      `/messages/${originals.get(owner).id}/conversation/0`,
      { user: owner },
    );
    const correspondence = await thread.json();
    expect(correspondence.items).toHaveLength(2);
    expect(
      correspondence.items.every(
        (m) => m.conversationId === correspondence.items[0].conversationId,
      ),
    ).toBe(true);
  }
});

test('native Sent scans resume Gmail pages and confirm only an exact marker match', async () => {
  const owner = await connect(account());
  const draft = await messageFixture(h.sql, {
    ownerId: owner,
    source: 'gmail',
    status: 'draft',
  });
  const createdAt = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [draft.id])
  ).rows[0].created_at;
  const pageRequests = [];
  const unrelatedIds = [
    'unrelated-1',
    'unrelated-2',
    'unrelated-3',
    'unrelated-4',
    'unrelated-5',
  ];
  fixture.mailboxResponse = (requestOwner, target) => {
    const url = new URL(target);
    if (url.searchParams.get('format') === 'full') {
      const id = url.pathname.split('/').at(-1);
      const isMatch = id === 'matched-native-send';
      const body = isMatch
        ? `<img src="https://glyph.example/gmail?glyph=${draft.token}">`
        : '<p>Unrelated Sent message</p>';
      return json({
        id,
        internalDate: String(createdAt.getTime() + 1_000),
        payload: {
          mimeType: 'text/html',
          body: { data: Buffer.from(body).toString('base64url') },
          headers: [
            { name: 'From', value: accounts.get(requestOwner) },
            { name: 'To', value: 'recipient@example.invalid' },
            { name: 'Message-ID', value: `<${id}@example.invalid>` },
          ],
        },
      });
    }
    const pageToken = url.searchParams.get('pageToken');
    pageRequests.push({
      pageToken,
      query: url.searchParams.get('q'),
      maxResults: url.searchParams.get('maxResults'),
    });
    return pageToken === 'page-two'
      ? json({ messages: [{ id: 'matched-native-send' }] })
      : json({
          messages: unrelatedIds.map((id) => ({ id })),
          nextPageToken: 'page-two',
        });
  };

  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
  expect(await syncNative(owner)).toEqual({ confirmed: 1, pending: 0 });
  expect(pageRequests).toHaveLength(2);
  expect(pageRequests[0]).toMatchObject({
    pageToken: null,
    maxResults: '5',
  });
  expect(pageRequests[0].query).toMatch(/^in:sent after:\d{4}\/\d{2}\/\d{2}$/);
  expect(pageRequests[1].pageToken).toBe('page-two');
  expect(
    (
      await h.sql(
        'SELECT status, gmail_id FROM glyph_messages WHERE id=$1 AND owner_id=$2',
        [draft.id, owner],
      )
    ).rows[0],
  ).toEqual({ status: 'sent', gmail_id: 'matched-native-send' });
});

test('newest Sent emails confirm immediately even while a backlog cursor is active', async () => {
  const owner = await connect(account());
  const olderDraft = await messageFixture(h.sql, {
    ownerId: owner,
    source: 'gmail',
    status: 'draft',
  });
  const olderCreatedAt = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [
      olderDraft.id,
    ])
  ).rows[0].created_at;

  let newerDraft = null;
  let newerCreatedAt = null;
  const pageTokens = [];
  fixture.mailboxResponse = (requestOwner, target) => {
    const url = new URL(target);
    if (url.searchParams.get('format') === 'full') {
      const id = url.pathname.split('/').at(-1);
      const match =
        id === 'newer-native-send'
          ? { token: newerDraft.token, at: newerCreatedAt }
          : id === 'older-native-send'
            ? { token: olderDraft.token, at: olderCreatedAt }
            : null;
      const body = match
        ? `<img src="https://glyph.example/gmail?glyph=${match.token}">`
        : '<p>Unrelated Sent message</p>';
      return json({
        id,
        internalDate: String((match?.at ?? olderCreatedAt).getTime() + 1_000),
        payload: {
          mimeType: 'text/html',
          body: { data: Buffer.from(body).toString('base64url') },
          headers: [
            { name: 'From', value: accounts.get(requestOwner) },
            { name: 'To', value: 'recipient@example.invalid' },
            { name: 'Message-ID', value: `<${id}@example.invalid>` },
          ],
        },
      });
    }
    const pageToken = url.searchParams.get('pageToken');
    pageTokens.push(pageToken);
    if (pageToken === 'backlog-page')
      return json({ messages: [{ id: 'older-native-send' }] });
    return newerDraft
      ? json({
          messages: [{ id: 'newer-native-send' }, { id: 'unrelated-head-1' }],
          nextPageToken: 'backlog-page',
        })
      : json({
          messages: [{ id: 'unrelated-head-1' }],
          nextPageToken: 'backlog-page',
        });
  };

  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  // First pass scans page 1 and saves backlog-page.
  expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });

  // A new draft is created and sent while backlog-page is pending.
  await new Promise((resolve) => setTimeout(resolve, 10));
  newerDraft = await messageFixture(h.sql, {
    ownerId: owner,
    source: 'gmail',
    status: 'draft',
  });
  newerCreatedAt = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [
      newerDraft.id,
    ])
  ).rows[0].created_at;

  // Next sync checks newest Sent messages first and confirms the new send
  // without discarding backlog-page.
  expect(await syncNative(owner)).toEqual({ confirmed: 1, pending: 1 });
  expect(
    (
      await h.sql(
        'SELECT status, gmail_id FROM glyph_messages WHERE id=$1 AND owner_id=$2',
        [newerDraft.id, owner],
      )
    ).rows[0],
  ).toEqual({ status: 'sent', gmail_id: 'newer-native-send' });

  // Subsequent sync resumes backlog-page and confirms the older draft.
  expect(await syncNative(owner)).toEqual({ confirmed: 1, pending: 0 });
  expect(
    (
      await h.sql(
        'SELECT status, gmail_id FROM glyph_messages WHERE id=$1 AND owner_id=$2',
        [olderDraft.id, owner],
      )
    ).rows[0],
  ).toEqual({ status: 'sent', gmail_id: 'older-native-send' });
  expect(pageTokens).toEqual([null, null, 'backlog-page']);
});

test('native Sent page failures leave the current cursor available for resumption', async () => {
  const owner = await connect(account());
  const draft = await messageFixture(h.sql, {
    ownerId: owner,
    source: 'gmail',
    status: 'draft',
  });
  const createdAt = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [draft.id])
  ).rows[0].created_at;
  let candidateReads = 0;
  let listRequests = 0;
  fixture.mailboxResponse = (requestOwner, target) => {
    const url = new URL(target);
    if (url.searchParams.get('format') !== 'full') {
      listRequests++;
      return json({ messages: [{ id: 'retryable-native-send' }] });
    }
    candidateReads++;
    if (candidateReads === 1) return json({}, 503);
    return json({
      id: 'retryable-native-send',
      internalDate: String(createdAt.getTime() + 1_000),
      payload: {
        mimeType: 'text/html',
        body: {
          data: Buffer.from(
            `<img src="https://glyph.example/gmail?glyph=${draft.token}">`,
          ).toString('base64url'),
        },
        headers: [
          { name: 'From', value: accounts.get(requestOwner) },
          { name: 'To', value: 'recipient@example.invalid' },
        ],
      },
    });
  };

  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  await expect(syncNative(owner)).rejects.toThrow(
    'Gmail Sent message check failed (503)',
  );
  expect(
    (
      await h.sql(
        'SELECT page_token, lease_token, lease_until FROM glyph_native_sync_states WHERE owner_id=$1',
        [owner],
      )
    ).rows[0],
  ).toEqual({ page_token: null, lease_token: null, lease_until: null });
  expect(await syncNative(owner)).toEqual({ confirmed: 1, pending: 0 });
  expect(listRequests).toBe(2);
  expect(candidateReads).toBe(2);
});

test('an expired native Sent page token restarts the scan without skipping drafts', async () => {
  const owner = await connect(account());
  const draft = await messageFixture(h.sql, {
    ownerId: owner,
    source: 'gmail',
    status: 'draft',
  });
  const createdAt = (
    await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [draft.id])
  ).rows[0].created_at;
  const pageTokens = [];
  fixture.mailboxResponse = (requestOwner, target) => {
    const url = new URL(target);
    if (url.searchParams.get('format') === 'full')
      return json({
        id: 'restarted-native-send',
        internalDate: String(createdAt.getTime() + 1_000),
        payload: {
          mimeType: 'text/html',
          body: {
            data: Buffer.from(
              `<img src="https://glyph.example/gmail?glyph=${draft.token}">`,
            ).toString('base64url'),
          },
          headers: [
            { name: 'From', value: accounts.get(requestOwner) },
            { name: 'To', value: 'recipient@example.invalid' },
          ],
        },
      });

    const pageToken = url.searchParams.get('pageToken');
    pageTokens.push(pageToken);
    if (pageToken === 'expired-page') return json({}, 400);
    if (pageToken) throw new Error('Expired cursor was not reset');
    return pageTokens.length === 1
      ? json({ messages: [], nextPageToken: 'expired-page' })
      : json({ messages: [{ id: 'restarted-native-send' }] });
  };

  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
  expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
  expect(await syncNative(owner)).toEqual({ confirmed: 1, pending: 0 });
  expect(pageTokens).toEqual([null, 'expired-page', null]);
});

test('native Sent cursors are discarded when the Gmail connection changes', async () => {
  const owner = await connect(account());
  await messageFixture(h.sql, {
    ownerId: owner,
    source: 'gmail',
    status: 'draft',
  });
  const pageTokens = [];
  fixture.mailboxResponse = (_requestOwner, target) => {
    const url = new URL(target);
    const pageToken = url.searchParams.get('pageToken');
    pageTokens.push(pageToken);
    if (pageToken) throw new Error('Previous mailbox cursor was reused');
    return json({
      messages: [],
      nextPageToken:
        pageTokens.length === 1 ? 'old-mailbox-page' : 'new-mailbox-page',
    });
  };

  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
  await connect(owner);
  expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
  expect(pageTokens).toEqual([null, null]);
});

test('disconnect invalidates an already claimed callback before it can save a replacement grant', async () => {
  const owner = await connect(account());
  const url = await start(owner);
  const arrived = Promise.withResolvers();
  const resume = Promise.withResolvers();
  fixture.tokenHook = async () => {
    arrived.resolve();
    await resume.promise;
  };
  const pending = callback(owner, url.searchParams.get('state'));
  await arrived.promise;
  expect(
    (await h.request('/gmail/authorization', { user: owner, method: 'DELETE' }))
      .status,
  ).toBe(200);
  resume.resolve();
  expect((await pending).headers.get('location')).toContain('gmail=failed');
  expect(
    (
      await h.sql(
        'SELECT encrypted_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].encrypted_tokens,
  ).toBeNull();
});

test('Google 401 disables the personal grant without retry or shared-connector fallback', async () => {
  const owner = await connect(account());
  fixture.mailboxResponse = () => json({}, 401);
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const before = calls.length;
  expect(
    (await userGmailRequest(owner, '/messages/send', { method: 'POST' }))
      .status,
  ).toBe(401);
  expect(calls.length - before).toBe(1);
  edge.proxy.mockClear();
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'unavailable',
  );
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('the existing owner migrates without changing legacy reply fingerprints', async () => {
  const owner = account();
  accounts.set(owner, 'sender@example.invalid');
  await messageFixture(h.sql, { ownerId: owner });
  await connect(owner);
  expect(
    (
      await h.sql(
        'SELECT reply_identity FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].reply_identity,
  ).toBe('gmail-connection-fixture:sender@example.invalid');
});
